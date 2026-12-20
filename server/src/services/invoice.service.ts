import { Types, type ClientSession } from "mongoose";
import type { z } from "zod";
import logger from "../config/logger.js";
import { env } from "../config/keys.js";
import {
  allocatePaymentKobo,
  computeInvoiceTotals,
  nextInvoiceStatus,
  resolveProfilePriceKobo,
  resolveQuantityPriceKobo,
} from "../libs/invoice.js";
import {
  createInvoiceToken,
  invoicePayUrl,
  invoiceTokenHash,
} from "../libs/invoice-token.js";
import type {
  createInvoiceSchema,
  listInvoicesQuerySchema,
} from "../libs/validations.js";
import type { PaymentAllocation } from "../types/invoice.js";
import customerModel from "../models/customer.model.js";
import invoiceModel, {
  type InvoiceItem,
  type IInvoice,
} from "../models/invoice.model.js";
import paymentModel from "../models/payment.model.js";
import productModel, {
  type IProduct,
  type ProductVariant,
} from "../models/product.model.js";
import storeModel from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import { logLocationActivity } from "./location-activity.service.js";
import { recordAudit } from "./audit.service.js";
import { buildInvoicePickList } from "../libs/pick-list.js";
import { deriveProductSummaries } from "./product.service.js";
import { EmailService } from "./email.service.js";
import { bumpListGeneration } from "../libs/cache.js";
import { captureServerEvent } from "../config/analytics.js";
import { triggerWorkflow } from "../workflows/client.js";
import { txOptions } from "../libs/transaction.js";

type ServiceError = { success: false; status: number; message: string };

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

const OPEN_INVOICE_STATUSES = ["sent", "partial"];

export const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Public invoice shape. Cost and profit are only included when the caller may
 * see them (owner/manager), so a staff or customer response can never carry
 * them by accident: the default is off.
 */
export const serializeInvoice = (
  invoice: IInvoice,
  canSeeCost = false,
) => {
  const profitKobo = canSeeCost
    ? invoice.items.reduce(
        (total, item) =>
          item.costUnitPriceKobo === undefined
            ? total
            : total + (item.unitPriceKobo - item.costUnitPriceKobo) * item.quantity,
        0,
      )
    : undefined;

  return {
  _id: invoice._id.toString(),
  number: invoice.number,
  customerId: invoice.customerId?.toString() ?? null,
  customer: invoice.customerSnapshot,
  storeId: invoice.storeId.toString(),
  items: invoice.items.map((item) => ({
    productId: item.productId.toString(),
    variantKey: item.variantKey ?? null,
    name: item.name,
    sku: item.sku ?? null,
    quantity: item.quantity,
    catalogueUnitPriceKobo: item.catalogueUnitPriceKobo,
    unitPriceKobo: item.unitPriceKobo,
    lineTotalKobo: item.lineTotalKobo,
    ...(canSeeCost &&
      item.costUnitPriceKobo !== undefined && {
        costUnitPriceKobo: item.costUnitPriceKobo,
        profitKobo:
          (item.unitPriceKobo - item.costUnitPriceKobo) * item.quantity,
      }),
  })),
  subtotalKobo: invoice.subtotalKobo,
  carriedBalanceKobo: invoice.carriedBalanceKobo,
  discountKobo: invoice.discountKobo,
  totalKobo: invoice.totalKobo,
  amountPaidKobo: invoice.amountPaidKobo,
  balanceKobo: invoice.balanceKobo,
  ...(profitKobo !== undefined && { profitKobo }),
  status: invoice.status,
  dueDate: invoice.dueDate ?? null,
  note: invoice.note ?? null,
  sentAt: invoice.sentAt ?? null,
  paidAt: invoice.paidAt ?? null,
  events: (invoice.events ?? []).map((event) => ({
    type: event.type,
    message: event.message,
    amountKobo: event.amountKobo ?? null,
    createdAt: event.createdAt,
  })),
  createdAt: invoice.createdAt,
  };
};

const getStoreIds = async (tenantId: Types.ObjectId) => {
  const stores = await storeModel.find({ tenantId }).select("_id").lean();
  return stores.map((store) => store._id);
};

const saveProductSummary = async (
  product: IProduct,
  storeIds: Types.ObjectId[],
) => {
  if (product.variants.length === 0) {
    // Legacy product: the product-level stock rows are the source of truth.
    product.quantityInStock = product.stockByLocation
      .filter((stock) => (stock.condition ?? "new") === "new")
      .reduce((total, stock) => total + stock.quantity, 0);
    product.damagedQuantity = product.stockByLocation
      .filter((stock) => stock.condition === "damaged")
      .reduce((total, stock) => total + stock.quantity, 0);
    await product.save();
    return;
  }

  const summary = deriveProductSummaries(
    product.variants as unknown as Parameters<
      typeof deriveProductSummaries
    >[0],
    storeIds,
  );
  product.stockByLocation = summary.stockByLocation;
  product.quantityInStock = summary.quantityInStock;
  product.damagedQuantity = summary.damagedQuantity;
  product.unitPriceKobo = summary.unitPriceKobo;
  await product.save();
};

type StockMove = {
  product: IProduct;
  variantKey: string;
  quantity: number;
};

const stockKey = (productId: string, variantKey: string) =>
  JSON.stringify([productId, variantKey]);

const getStockContainer = (
  product: IProduct,
  variantKey: string,
) => {
  const variant =
    product.variants.find((item) => item.key === variantKey) ??
    product.variants[0];
  // Legacy products without variants keep stock on the product itself.
  return variant ? variant.stockByLocation : product.stockByLocation;
};

const findStockRow = (
  product: IProduct,
  variantKey: string,
  storeId: string,
) => {
  const container = getStockContainer(product, variantKey);
  // Create the row lazily so a location that never held this item can receive it.
  let row = container.find(
    (stock) =>
      stock.storeId.toString() === storeId &&
      (stock.condition ?? "new") === "new",
  );
  if (!row) {
    container.push({
      storeId: new Types.ObjectId(storeId),
      quantity: 0,
      condition: "new",
    });
    row = container[container.length - 1];
  }
  return row;
};

/**
 * Apply signed stock moves to the variant rows (the source of truth) and
 * rebuild each product summary. Positive quantities deduct stock and require
 * enough at the location; negative quantities restore it.
 */
export const applyStockMoves = async ({
  moves,
  storeId,
  tenantId,
}: {
  moves: StockMove[];
  storeId: string;
  tenantId: Types.ObjectId;
}): Promise<{ success: true } | ServiceError> => {
  const storeIds = await getStoreIds(tenantId);

  // Validate all deductions before touching anything (all-or-nothing check).
  const remaining = new Map<string, number>();
  for (const move of moves) {
    if (move.quantity <= 0) continue;
    const key = stockKey(move.product._id.toString(), move.variantKey);
    if (!remaining.has(key)) {
      const row = getStockContainer(move.product, move.variantKey).find(
        (stock) =>
          stock.storeId.toString() === storeId &&
          (stock.condition ?? "new") === "new",
      );
      remaining.set(key, row?.quantity ?? 0);
    }
    const available = remaining.get(key) ?? 0;
    if (available < move.quantity) {
      return {
        success: false,
        status: 400,
        message: `Only ${available} unit(s) of ${move.product.name} are available at this location.`,
      };
    }
    remaining.set(key, available - move.quantity);
  }

  const touched = new Map<string, IProduct>();
  const applied: StockMove[] = [];
  try {
    for (const move of moves) {
      if (move.quantity === 0) continue;
      const row = findStockRow(move.product, move.variantKey, storeId);
      if (!row) {
        return {
          success: false,
          status: 400,
          message: `A stock row for ${move.product.name} could not be found.`,
        };
      }
      row.quantity -= move.quantity;
      if (row.quantity < 0) row.quantity = 0;
      applied.push(move);
      touched.set(move.product._id.toString(), move.product);
    }

    for (const product of touched.values()) {
      await saveProductSummary(product, storeIds);
    }
    return { success: true };
  } catch (error) {
    // Best-effort rollback of the in-memory rows we already changed.
    for (const move of applied) {
      const row = findStockRow(move.product, move.variantKey, storeId);
      if (row) row.quantity = Math.max(0, row.quantity + move.quantity);
    }
    for (const product of touched.values()) {
      try {
        await saveProductSummary(product, storeIds);
      } catch {
        // Keep the original error.
      }
    }
    throw error;
  }
};

const resolveCustomer = async (
  tenantId: Types.ObjectId,
  customerId: string,
) => {
  if (!Types.ObjectId.isValid(customerId)) return null;
  return customerModel.findOne({
    _id: new Types.ObjectId(customerId),
    tenantId,
    isActive: true,
  });
};

const sumOpenBalances = async (
  tenantId: Types.ObjectId,
  customerId: Types.ObjectId,
): Promise<number> => {
  const rows = await invoiceModel
    .find({
      tenantId,
      customerId,
      status: { $in: OPEN_INVOICE_STATUSES },
    })
    .select("balanceKobo")
    .lean();
  return rows.reduce((total, row) => total + row.balanceKobo, 0);
};

const nextInvoiceNumber = async (tenantId: Types.ObjectId): Promise<string> => {
  const tenant = await tenantModel.findByIdAndUpdate(
    tenantId,
    { $inc: { invoiceSequence: 1 } },
    { returnDocument: "after" },
  );
  const sequence = tenant?.invoiceSequence ?? 1;
  return `INV-${String(sequence).padStart(4, "0")}`;
};

type PricedItem = {
  item: InvoiceItem;
  product: IProduct;
  variantKey: string;
};

const priceItems = async ({
  tenantId,
  profile,
  items,
}: {
  tenantId: Types.ObjectId;
  profile: "retail" | "semiWholesale" | "bulkImporter";
  items: z.infer<typeof createInvoiceSchema>["items"];
}): Promise<{ success: true; priced: PricedItem[] } | ServiceError> => {
  const productIds = [...new Set(items.map((item) => item.productId))];
  if (productIds.some((id) => !Types.ObjectId.isValid(id))) {
    return { success: false, status: 400, message: "Invalid product." };
  }

  const products = await productModel.find({
    _id: { $in: productIds.map((id) => new Types.ObjectId(id)) },
    tenantId,
    archivedAt: { $exists: false },
  });
  if (products.length !== productIds.length) {
    return {
      success: false,
      status: 404,
      message: "One of the products was not found.",
    };
  }
  const byId = new Map(
    products.map((product) => [product._id.toString(), product]),
  );

  const priced: PricedItem[] = [];
  for (const item of items) {
    const product = byId.get(item.productId)!;
    const variant =
      (item.variantKey
        ? product.variants.find(
            (entry: ProductVariant) => entry.key === item.variantKey,
          )
        : product.variants[0]) ??
      product.variants[0] ??
      null;
    // Legacy products have no variants; their product-level prices and stock
    // rows are used under the implicit "default" variant.
    const variantKey = variant?.key ?? "default";

    const prices = variant?.prices ?? product.prices;
    const basePriceKobo = resolveProfilePriceKobo({
      retailPriceKobo: prices.retailPriceKobo,
      semiWholesalePriceKobo: prices.semiWholesalePriceKobo,
      bulkImporterPriceKobo: prices.bulkImporterPriceKobo,
      profile,
    });
    const catalogueUnitPriceKobo = resolveQuantityPriceKobo({
      basePriceKobo,
      priceBreaks: variant?.priceBreaks ?? product.priceBreaks ?? [],
      quantity: item.quantity,
    });
    const unitPriceKobo = item.unitPriceKobo ?? catalogueUnitPriceKobo;
    // Snapshot what it cost at issue time: later cost edits must not rewrite
    // the profit of an invoice that was already sent.
    const costUnitPriceKobo = variant?.costPriceKobo ?? product.costPriceKobo;

    priced.push({
      product,
      variantKey,
      item: {
        productId: product._id,
        ...(variantKey !== "default" && { variantKey }),
        name: product.name,
        ...(variant?.sku && { sku: variant.sku }),
        quantity: item.quantity,
        catalogueUnitPriceKobo,
        unitPriceKobo,
        lineTotalKobo: unitPriceKobo * item.quantity,
        ...(costUnitPriceKobo !== undefined && { costUnitPriceKobo }),
      },
    });
  }

  return { success: true, priced };
};

const invoiceResult = (
  invoice: IInvoice,
  actorRole: "owner" | "manager" | "staff",
  replayed = false,
) => {
  const token = createInvoiceToken(
    invoice._id.toString(),
    invoice.tokenVersion,
  );
  return {
    success: true as const,
    invoice: serializeInvoice(invoice, actorRole !== "staff"),
    token,
    payUrl: invoicePayUrl(token),
    ...(replayed && { replayed: true }),
  };
};

export const createInvoiceService = async (
  tenantId: string,
  userId: string,
  actorRole: "owner" | "manager" | "staff",
  input: z.infer<typeof createInvoiceSchema>,
): Promise<
  | {
      success: true;
      invoice: ReturnType<typeof serializeInvoice>;
      token: string;
      payUrl: string;
      replayed?: boolean;
    }
  | ServiceError
> => {
  const tenantObjectId = new Types.ObjectId(tenantId);

  // Fast path for a replay: the first attempt already issued this offline
  // invoice. Checked before stock, credit, or numbering so nothing runs twice.
  if (input.idempotencyKey) {
    const existing = await invoiceModel.findOne({
      tenantId: tenantObjectId,
      idempotencyKey: input.idempotencyKey,
    });
    if (existing) return invoiceResult(existing, actorRole, true);
  }

  const store = await storeModel.findOne({
    _id: new Types.ObjectId(input.storeId),
    tenantId: tenantObjectId,
    archivedAt: { $exists: false },
  });
  if (!store) {
    return { success: false, status: 404, message: "Location not found." };
  }

  const customer = await resolveCustomer(tenantObjectId, input.customerId);
  if (!customer) {
    return { success: false, status: 404, message: "Customer not found." };
  }

  const priced = await priceItems({
    tenantId: tenantObjectId,
    profile: customer.priceProfile,
    items: input.items,
  });
  if (!priced.success) return priced;

  const items = priced.priced.map((entry) => entry.item);
  const subtotalKobo = items.reduce(
    (total, item) => total + item.lineTotalKobo,
    0,
  );
  const discountKobo = Math.min(input.discountKobo ?? 0, subtotalKobo);

  let carriedBalanceKobo = 0;
  if (input.carryPreviousBalance) {
    carriedBalanceKobo = await sumOpenBalances(tenantObjectId, customer._id);
  }

  const totals = computeInvoiceTotals({
    items,
    discountKobo,
    carriedBalanceKobo,
  });

  if (customer.creditLimitKobo !== undefined && customer.creditLimitKobo !== null) {
    const outstanding = await sumOpenBalances(tenantObjectId, customer._id);
    // The carried balance is already part of outstanding; only the new goods
    // add debt.
    const debtAfter = outstanding + subtotalKobo - discountKobo;
    if (debtAfter > customer.creditLimitKobo) {
      if (!input.overrideCreditLimit) {
        return {
          success: false,
          status: 409,
          message:
            "This invoice would exceed the customer's credit limit.",
        };
      }
      if (actorRole !== "owner") {
        return {
          success: false,
          status: 403,
          message: "Only the owner can override a credit limit.",
        };
      }
      if (!input.overrideReason) {
        return {
          success: false,
          status: 400,
          message: "Give a reason for overriding the credit limit.",
        };
      }
      logger.warn(
        {
          tenantId,
          customerId: customer._id.toString(),
          debtAfter,
          limit: customer.creditLimitKobo,
          reason: input.overrideReason,
        },
        "Credit limit overridden for an invoice",
      );
    }
  }

  const stock = await applyStockMoves({
    moves: priced.priced.map((entry) => ({
      product: entry.product,
      variantKey: entry.variantKey,
      quantity: entry.item.quantity,
    })),
    storeId: input.storeId,
    tenantId: tenantObjectId,
  });
  if (!stock.success) return stock;

  const invoiceId = new Types.ObjectId();
  const token = createInvoiceToken(invoiceId.toString(), 0);
  const now = new Date();

  let invoice: IInvoice;
  try {
    invoice = await invoiceModel.create({
      _id: invoiceId,
      tenantId: tenantObjectId,
      customerId: customer._id,
      customerSnapshot: {
        name: customer.name,
        phone: customer.phone,
        ...(customer.email && { email: customer.email }),
      },
      storeId: store._id,
      number: await nextInvoiceNumber(tenantObjectId),
      tokenHash: invoiceTokenHash(token),
      tokenVersion: 0,
      items,
      subtotalKobo: totals.subtotalKobo,
      carriedBalanceKobo,
      discountKobo: totals.discountKobo,
      totalKobo: totals.totalKobo,
      amountPaidKobo: 0,
      balanceKobo: totals.totalKobo,
      status: "sent",
      stockAppliedAt: now,
      ...(input.dueDate && { dueDate: input.dueDate }),
      ...(input.note && { note: input.note }),
      ...(input.idempotencyKey && { idempotencyKey: input.idempotencyKey }),
      ...(items.some((item) => item.unitPriceKobo !== item.catalogueUnitPriceKobo) && {
        priceOverriddenBy: new Types.ObjectId(userId),
      }),
      createdBy: new Types.ObjectId(userId),
      sentAt: now,
      events: [
        {
          type: "sent",
          message: `Invoice created and sent to ${customer.name}`,
          createdAt: now,
        },
      ],
    });
  } catch (error) {
    // The invoice write failed after stock was deducted: put the stock back so
    // a failed create (including a racing duplicate) never loses inventory.
    try {
      await applyStockMoves({
        moves: priced.priced.map((entry) => ({
          product: entry.product,
          variantKey: entry.variantKey,
          quantity: -entry.item.quantity,
        })),
        storeId: input.storeId,
        tenantId: tenantObjectId,
      });
    } catch (rollbackError) {
      logger.error(
        { err: rollbackError, invoiceId: invoiceId.toString() },
        "Could not restore stock after a failed invoice create",
      );
    }
    if (isDuplicateKeyError(error) && input.idempotencyKey) {
      const existing = await invoiceModel.findOne({
        tenantId: tenantObjectId,
        idempotencyKey: input.idempotencyKey,
      });
      if (existing) return invoiceResult(existing, actorRole, true);
      return {
        success: false,
        status: 409,
        message: "This invoice is already being saved. Try again in a moment.",
      };
    }
    throw error;
  }

  await logLocationActivity({
    tenantId,
    storeId: input.storeId,
    actorId: userId,
    type: "adjustment",
    message: `Invoice ${invoice.number} issued to ${customer.name} (${items.length} item${items.length === 1 ? "" : "s"})`,
    metadata: { invoiceId: invoiceId.toString() },
  });

  await recordAudit({
    tenantId,
    actorId: userId,
    action: "invoice_issued",
    targetType: "invoice",
    targetId: invoiceId.toString(),
    summary: `Issued invoice ${invoice.number} to ${customer.name}`,
    metadata: {
      items: items.length,
      totalKobo: totals.totalKobo,
      overridden: items.some(
        (item) => item.unitPriceKobo !== item.catalogueUnitPriceKobo,
      ),
    },
  });

  // Durable reminders on day 3 and 7; a payment cancels the run.
  const reminderRunId = await triggerWorkflow({
    workflowRunId: `invoice-reminder-${invoiceId.toString()}`,
    path: "invoice-reminders",
    body: { invoiceId: invoiceId.toString() },
  });
  if (reminderRunId) {
    await invoiceModel.updateOne(
      { _id: invoiceId },
      { $set: { reminderWorkflowRunId: reminderRunId } },
    );
  }

  // Email the bill automatically when the customer has an address. The link is
  // also returned to the trader for WhatsApp, so a failure here is not fatal.
  if (customer.email) {
    try {
      const tenantProfile = await tenantModel
        .findById(tenantObjectId)
        .select("payoutAccount")
        .lean();
      await EmailService.sendInvoiceEmail({
        to: customer.email,
        businessName: store.businessName,
        customerName: customer.name,
        invoiceNumber: invoice.number,
        totalKobo: invoice.totalKobo,
        balanceKobo: invoice.balanceKobo,
        ...(invoice.dueDate && { dueDate: invoice.dueDate }),
        payLink: invoicePayUrl(token),
        bankAccount: tenantProfile?.payoutAccount ?? null,
      });
    } catch (error) {
      logger.error(
        { err: error, invoiceId: invoiceId.toString() },
        "Invoice email could not be queued",
      );
    }
  }

  await bumpListGeneration("products");

  // Server-side so ad-blockers can't hide the conversion funnel.
  captureServerEvent(userId, "invoice_issued", {
    tenantId: tenantObjectId.toString(),
    invoiceId: invoiceId.toString(),
    totalKobo: invoice.totalKobo,
    itemCount: invoice.items.length,
    role: actorRole,
  });

  return {
    success: true,
    invoice: serializeInvoice(invoice, actorRole !== "staff"),
    token,
    payUrl: invoicePayUrl(token),
  };
};export const listInvoicesService = async (
  tenantId: string,
  query: z.infer<typeof listInvoicesQuerySchema>,
  canSeeCost = false,
) => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const filter: Record<string, unknown> = { tenantId: tenantObjectId };

  if (query.customerId) {
    filter.customerId = new Types.ObjectId(query.customerId);
  }
  if (query.storeId) {
    filter.storeId = new Types.ObjectId(query.storeId);
  }
  if (query.status) filter.status = query.status;
  if (query.search) {
    const pattern = escapeRegex(query.search);
    filter.$or = [
      { number: { $regex: pattern, $options: "i" } },
      { "customerSnapshot.name": { $regex: pattern, $options: "i" } },
      { "customerSnapshot.phone": { $regex: pattern, $options: "i" } },
    ];
  }

  const [invoices, total] = await Promise.all([
    invoiceModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    invoiceModel.countDocuments(filter),
  ]);

  const summaryRows = await invoiceModel.aggregate<{
    totalBilledKobo: number;
    totalCollectedKobo: number;
    openInvoices: number;
    invoiceCount: number;
  }>([
    { $match: { tenantId: tenantObjectId, status: { $ne: "void" } } },
    {
      $group: {
        _id: null,
        totalBilledKobo: { $sum: "$totalKobo" },
        totalCollectedKobo: { $sum: "$amountPaidKobo" },
        openInvoices: {
          $sum: { $cond: [{ $gt: ["$balanceKobo", 0] }, 1, 0] },
        },
        invoiceCount: { $sum: 1 },
      },
    },
  ]);
  const summary = summaryRows[0];

  const totalPages = Math.ceil(total / query.limit);
  return {
    items: invoices.map((invoice) => serializeInvoice(invoice, canSeeCost)),
    summary: {
      invoiceCount: summary?.invoiceCount ?? 0,
      totalBilledKobo: summary?.totalBilledKobo ?? 0,
      totalCollectedKobo: summary?.totalCollectedKobo ?? 0,
      openInvoices: summary?.openInvoices ?? 0,
    },
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext: query.page < totalPages,
      hasPrev: query.page > 1,
    },
  };
};

export const getInvoiceService = async (
  tenantId: string,
  invoiceId: string,
  canSeeCost = false,
): Promise<
  | {
      success: true;
      invoice: ReturnType<typeof serializeInvoice>;
      payments: Array<Record<string, unknown>>;
      pickList: ReturnType<typeof buildInvoicePickList>;
      token: string;
      payUrl: string;
    }
  | ServiceError
> => {
  if (!Types.ObjectId.isValid(invoiceId)) {
    return { success: false, status: 400, message: "Invalid invoice." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const invoice = await invoiceModel.findOne({
    _id: new Types.ObjectId(invoiceId),
    tenantId: tenantObjectId,
  });
  if (!invoice) {
    return { success: false, status: 404, message: "Invoice not found." };
  }

  const productIdSet = new Set<string>();
  for (const item of invoice.items as InvoiceItem[]) {
    productIdSet.add(item.productId.toString());
  }
  const productIds = [...productIdSet].map((id) => new Types.ObjectId(id));
  const [payments, products, store] = await Promise.all([
    paymentModel
      .find({ invoiceId: invoice._id })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean(),
    productModel
      .find({ _id: { $in: productIds }, tenantId: tenantObjectId })
      .select("stockByLocation variants")
      .lean(),
    storeModel
      .findOne({ _id: invoice.storeId, tenantId: tenantObjectId })
      .select("store.location store.shop")
      .lean(),
  ]);
  const token = createInvoiceToken(
    invoice._id.toString(),
    invoice.tokenVersion,
  );

  return {
    success: true,
    invoice: serializeInvoice(invoice, canSeeCost),
    payments: payments.map((payment) => ({
      _id: payment._id.toString(),
      provider: payment.provider,
      reference: payment.reference,
      amountKobo: payment.amountKobo,
      status: payment.status,
      channel: payment.channel ?? null,
      paidAt: payment.paidAt ?? null,
      createdAt: payment.createdAt,
    })),
    pickList: buildInvoicePickList(
      invoice,
      products,
      store ? { location: store.store.location, shop: store.store.shop } : null,
    ),
    token,
    payUrl: invoicePayUrl(token),
  };
};

export const rotateInvoiceTokenService = async (
  tenantId: string,
  invoiceId: string,
): Promise<{ success: true; token: string; payUrl: string } | ServiceError> => {
  if (!Types.ObjectId.isValid(invoiceId)) {
    return { success: false, status: 400, message: "Invalid invoice." };
  }
  const invoice = await invoiceModel.findOne({
    _id: new Types.ObjectId(invoiceId),
    tenantId: new Types.ObjectId(tenantId),
  });
  if (!invoice) {
    return { success: false, status: 404, message: "Invoice not found." };
  }

  invoice.tokenVersion += 1;
  const token = createInvoiceToken(
    invoice._id.toString(),
    invoice.tokenVersion,
  );
  invoice.tokenHash = invoiceTokenHash(token);
  invoice.events.push({
    type: "link_rotated",
    message: "Payment link rotated; the old link no longer works",
    createdAt: new Date(),
  });
  await invoice.save();

  return { success: true, token, payUrl: invoicePayUrl(token) };
};

export const voidInvoiceService = async (
  tenantId: string,
  userId: string,
  invoiceId: string,
): Promise<{ success: true; message: string } | ServiceError> => {
  if (!Types.ObjectId.isValid(invoiceId)) {
    return { success: false, status: 400, message: "Invalid invoice." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const invoice = await invoiceModel.findOne({
    _id: new Types.ObjectId(invoiceId),
    tenantId: tenantObjectId,
  });
  if (!invoice) {
    return { success: false, status: 404, message: "Invoice not found." };
  }
  if (invoice.status === "void") {
    return { success: true, message: "Invoice already void." };
  }
  if (invoice.amountPaidKobo > 0) {
    return {
      success: false,
      status: 409,
      message: "A paid invoice cannot be voided.",
    };
  }

  if (invoice.stockAppliedAt) {
    const products = await productModel.find({
      _id: { $in: invoice.items.map((item: InvoiceItem) => item.productId) },
      tenantId: tenantObjectId,
    });
    const byId = new Map(
      products.map((product) => [product._id.toString(), product]),
    );
    const moves = invoice.items.flatMap((item: InvoiceItem) => {
      const product = byId.get(item.productId.toString());
      return product
        ? [
            {
              product,
              variantKey: item.variantKey ?? product.variants[0]?.key ?? "default",
              quantity: -item.quantity,
            },
          ]
        : [];
    });
    const restored = await applyStockMoves({
      moves,
      storeId: invoice.storeId.toString(),
      tenantId: tenantObjectId,
    });
    if (!restored.success) return restored;
  }

  invoice.status = "void";
  invoice.stockAppliedAt = undefined;
  invoice.events.push({
    type: "void",
    message: "Invoice cancelled; deducted stock was returned",
    actorId: new Types.ObjectId(userId),
    createdAt: new Date(),
  });
  await invoice.save();

  await logLocationActivity({
    tenantId,
    storeId: invoice.storeId.toString(),
    actorId: userId,
    type: "adjustment",
    message: `Invoice ${invoice.number} was voided`,
    metadata: { invoiceId: invoice._id.toString() },
  });
  await recordAudit({
    tenantId,
    actorId: userId,
    action: "invoice_voided",
    targetType: "invoice",
    targetId: invoice._id.toString(),
    summary: `Voided invoice ${invoice.number}`,
    metadata: {
      totalKobo: invoice.totalKobo,
      paidKobo: invoice.amountPaidKobo,
    },
  });
  await bumpListGeneration("products");

  return { success: true, message: "Invoice voided." };
};

/**
 * Split a succeeded payment across the customer's open invoices, oldest first,
 * and keep any surplus as customer credit.
 */
export const applyPaymentAllocation = async ({
  tenantId,
  invoice,
  amountKobo,
  source,
  session = null,
}: {
  tenantId: Types.ObjectId;
  invoice: IInvoice;
  amountKobo: number;
  source: "paystack" | "cash" | "manual";
  session?: ClientSession | null;
}): Promise<{
  allocatedKobo: number;
  surplusKobo: number;
  /** Which invoices were credited, so a chargeback can be reversed exactly. */
  allocations: PaymentAllocation[];
  /** Reminder workflows to cancel after the transaction commits. */
  reminderWorkflowRunIds: string[];
}> => {
  // Read fresh inside the session: a retried transaction must allocate against
  // the balances left by the previous attempt (or a concurrent payment), not a
  // stale copy loaded before the transaction began.
  const sourceInvoice = await invoiceModel
    .findOne({ _id: invoice._id, tenantId })
    .session(session ?? null);
  if (!sourceInvoice) {
    throw new Error("Invoice disappeared during payment allocation");
  }

  const openInvoices = sourceInvoice.customerId
    ? await invoiceModel
        .find({
          tenantId,
          customerId: sourceInvoice.customerId,
          status: { $in: OPEN_INVOICE_STATUSES },
        })
        .sort({ createdAt: 1, _id: 1 })
        .session(session ?? null)
    : [sourceInvoice];

  const { allocations, surplusKobo } = allocatePaymentKobo(
    openInvoices.map((entry) => ({
      id: entry._id.toString(),
      balanceKobo: entry.balanceKobo,
    })),
    amountKobo,
  );

  const sourceLabel =
    source === "paystack"
      ? "Paystack"
      : source === "cash"
        ? "cash"
        : "bank transfer (confirmed)";

  const byId = new Map(
    openInvoices.map((entry) => [entry._id.toString(), entry]),
  );
  const reminderWorkflowRunIds: string[] = [];
  for (const allocation of allocations) {
    const target = byId.get(allocation.id);
    if (!target) continue;
    const eventTime = new Date();
    target.amountPaidKobo += allocation.amountKobo;
    target.balanceKobo = Math.max(
      0,
      target.totalKobo - target.amountPaidKobo,
    );
    target.status = nextInvoiceStatus(
      target.totalKobo,
      target.amountPaidKobo,
    );
    target.events.push({
      type: "payment",
      message: `Payment received via ${sourceLabel}`,
      amountKobo: allocation.amountKobo,
      createdAt: eventTime,
    });
    if (target.status === "paid") {
      target.paidAt = eventTime;
      target.events.push({
        type: "paid",
        message: "Invoice fully paid",
        createdAt: eventTime,
      });
      if (target.reminderWorkflowRunId) {
        reminderWorkflowRunIds.push(target.reminderWorkflowRunId);
      }
    }
    await target.save(txOptions(session));
  }

  if (surplusKobo > 0 && sourceInvoice.customerId) {
    await customerModel.updateOne(
      { _id: sourceInvoice.customerId, tenantId },
      { $inc: { creditBalanceKobo: surplusKobo } },
      txOptions(session),
    );
  }

  return {
    allocatedKobo: allocations.reduce(
      (total, allocation) => total + allocation.amountKobo,
      0,
    ),
    surplusKobo,
    allocations: allocations.map((allocation) => ({
      invoiceId: allocation.id,
      amountKobo: allocation.amountKobo,
    })),
    reminderWorkflowRunIds,
  };
};

export const customerOpenBalance = sumOpenBalances;
export const invoiceStatusesThatAreOpen = OPEN_INVOICE_STATUSES;
export const clientInvoiceBaseUrl = env.CLIENT_URL;
