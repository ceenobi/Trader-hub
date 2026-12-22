import { Types, type ClientSession } from "mongoose";
import type { z } from "zod";
import logger from "../config/logger.js";
import { env } from "../config/keys.js";
import {
  allocatePaymentKobo,
  computeInvoiceTotals,
  invoiceBalanceKobo,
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
import { cancelWorkflow, triggerWorkflow } from "../workflows/client.js";
import { runInTransaction, txOptions } from "../libs/transaction.js";
import {
  isStoreInScope,
  scopeStoreFilter,
  storeAccessDenied,
  type StoreScope,
} from "../libs/store-scope.js";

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
  carriedOutKobo: invoice.carriedOutKobo ?? 0,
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

const getStoreIds = async (
  tenantId: Types.ObjectId,
  session: ClientSession | null = null,
) => {
  const stores = await storeModel
    .find({ tenantId })
    .select("_id")
    .session(session ?? null)
    .lean();
  return stores.map((store) => store._id);
};

const saveProductSummary = async (
  product: IProduct,
  storeIds: Types.ObjectId[],
  session: ClientSession | null = null,
) => {
  if (product.variants.length === 0) {
    // Legacy product: the product-level stock rows are the source of truth.
    product.quantityInStock = product.stockByLocation
      .filter((stock) => (stock.condition ?? "new") === "new")
      .reduce((total, stock) => total + stock.quantity, 0);
    product.damagedQuantity = product.stockByLocation
      .filter((stock) => stock.condition === "damaged")
      .reduce((total, stock) => total + stock.quantity, 0);
    await product.save(txOptions(session));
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
  await product.save(txOptions(session));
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
  session = null,
}: {
  moves: StockMove[];
  storeId: string;
  tenantId: Types.ObjectId;
  /** Pass the surrounding transaction session so stock and the invoice commit together. */
  session?: ClientSession | null;
}): Promise<{ success: true } | ServiceError> => {
  const storeIds = await getStoreIds(tenantId, session);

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
      await saveProductSummary(product, storeIds, session);
    }
    return { success: true };
  } catch (error) {
    // Best-effort rollback of the in-memory rows we already changed. Inside a
    // transaction the abort discards every write, so never save outside it.
    for (const move of applied) {
      const row = findStockRow(move.product, move.variantKey, storeId);
      if (row) row.quantity = Math.max(0, row.quantity + move.quantity);
    }
    if (!session) {
      for (const product of touched.values()) {
        try {
          await saveProductSummary(product, storeIds);
        } catch {
          // Keep the original error.
        }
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

const nextInvoiceNumber = async (
  tenantId: Types.ObjectId,
  session: ClientSession | null = null,
): Promise<string> => {
  const tenant = await tenantModel.findByIdAndUpdate(
    tenantId,
    { $inc: { invoiceSequence: 1 } },
    { returnDocument: "after", ...txOptions(session) },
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
  scope: StoreScope = null,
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

  if (!isStoreInScope(scope, input.storeId)) {
    return storeAccessDenied();
  }

  // Fast path for a replay: the first attempt already issued this offline
  // invoice. Checked before stock, credit, or numbering so nothing runs twice.
  if (input.idempotencyKey) {
    const existing = await invoiceModel.findOne({
      tenantId: tenantObjectId,
      idempotencyKey: input.idempotencyKey,
    });
    if (existing) {
      if (!isStoreInScope(scope, existing.storeId.toString())) {
        return storeAccessDenied();
      }
      return invoiceResult(existing, actorRole, true);
    }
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

  if (customer.creditLimitKobo !== undefined && customer.creditLimitKobo !== null) {
    const outstanding = await sumOpenBalances(tenantObjectId, customer._id);
    // Carrying only moves the old balance onto this bill; it does not add debt.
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

  const invoiceId = new Types.ObjectId();
  const token = createInvoiceToken(invoiceId.toString(), 0);
  const now = new Date();

  let invoice: IInvoice;
  let carriedBalanceKobo = 0;
  let carriedReminderRunIds: string[] = [];
  type CreateInvoiceOutcome =
    | { kind: "error"; error: ServiceError }
    | {
        kind: "created";
        invoice: IInvoice;
        carriedBalanceKobo: number;
        reminderRunIds: string[];
      };
  try {
    const outcome = await runInTransaction<CreateInvoiceOutcome>(async (session) => {
      // Stock moves and the invoice commit together. Products are re-read in
      // the session so a concurrent sale cannot be overwritten by a stale copy
      // (the guard would otherwise pass twice for the last unit).
      const freshProducts = await productModel
        .find({
          _id: { $in: priced.priced.map((entry) => entry.product._id) },
          tenantId: tenantObjectId,
        })
        .session(session ?? null);
      const freshById = new Map(
        freshProducts.map((product) => [product._id.toString(), product]),
      );
      const moves = priced.priced.flatMap((entry) => {
        const product = freshById.get(entry.product._id.toString());
        return product
          ? [
              {
                product,
                variantKey: entry.variantKey,
                quantity: entry.item.quantity,
              },
            ]
          : [];
      });
      if (moves.length !== priced.priced.length) {
        return {
          kind: "error",
          error: {
            success: false as const,
            status: 409,
            message:
              "One of the products changed while the bill was being saved. Try again.",
          },
        };
      }
      const stock = await applyStockMoves({
        moves,
        storeId: input.storeId,
        tenantId: tenantObjectId,
        session,
      });
      if (!stock.success) return { kind: "error", error: stock };

      // Carrying closes the older open bills into this one, so the same debt
      // lives in exactly one place and can never be counted twice.
      const carrySources = input.carryPreviousBalance
        ? await invoiceModel
            .find({
              tenantId: tenantObjectId,
              customerId: customer._id,
              status: { $in: OPEN_INVOICE_STATUSES },
              balanceKobo: { $gt: 0 },
              ...scopeStoreFilter(scope),
            })
            .sort({ createdAt: 1, _id: 1 })
            .session(session ?? null)
        : [];
      const carried = carrySources.reduce(
        (total, source) => total + source.balanceKobo,
        0,
      );
      const totals = computeInvoiceTotals({
        items,
        discountKobo,
        carriedBalanceKobo: carried,
      });
      const number = await nextInvoiceNumber(tenantObjectId, session);
      const [created] = await invoiceModel.create(
        [
          {
            _id: invoiceId,
            tenantId: tenantObjectId,
            customerId: customer._id,
            customerSnapshot: {
              name: customer.name,
              phone: customer.phone,
              ...(customer.email && { email: customer.email }),
            },
            storeId: store._id,
            number,
            tokenHash: invoiceTokenHash(token),
            tokenVersion: 0,
            items,
            subtotalKobo: totals.subtotalKobo,
            carriedBalanceKobo: carried,
            carriedFrom: carrySources.map((source) => ({
              invoiceId: source._id,
              amountKobo: source.balanceKobo,
            })),
            discountKobo: totals.discountKobo,
            totalKobo: totals.totalKobo,
            amountPaidKobo: 0,
            balanceKobo: invoiceBalanceKobo({
              totalKobo: totals.totalKobo,
              amountPaidKobo: 0,
            }),
            status: "sent",
            stockAppliedAt: now,
            ...(input.dueDate && { dueDate: input.dueDate }),
            ...(input.note && { note: input.note }),
            ...(input.idempotencyKey && { idempotencyKey: input.idempotencyKey }),
            ...(items.some(
              (item) => item.unitPriceKobo !== item.catalogueUnitPriceKobo,
            ) && {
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
          },
        ],
        txOptions(session),
      );

      for (const source of carrySources) {
        const carriedAmountKobo = source.balanceKobo;
        const carriedOutKobo =
          Math.max(0, source.carriedOutKobo ?? 0) + carriedAmountKobo;
        source.carriedOutKobo = carriedOutKobo;
        source.balanceKobo = invoiceBalanceKobo({
          totalKobo: source.totalKobo,
          amountPaidKobo: source.amountPaidKobo,
          carriedOutKobo,
        });
        source.status = nextInvoiceStatus({
          totalKobo: source.totalKobo,
          amountPaidKobo: source.amountPaidKobo,
          carriedOutKobo,
        });
        source.events.push({
          type: "carried",
          message: `Balance carried forward to ${number}`,
          amountKobo: carriedAmountKobo,
          createdAt: now,
        });
        await source.save(txOptions(session));
      }

      const reminderRunIds = carrySources
        .map((source) => source.reminderWorkflowRunId)
        .filter((runId): runId is string => Boolean(runId));

      return {
        kind: "created",
        invoice: created,
        carriedBalanceKobo: carried,
        reminderRunIds,
      };
    });
    if (outcome.kind === "error") return outcome.error;
    invoice = outcome.invoice;
    carriedBalanceKobo = outcome.carriedBalanceKobo;
    carriedReminderRunIds = outcome.reminderRunIds;
  } catch (error) {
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

  // Carried bills are no longer owed on their own; stop their reminders so
  // the customer is not chased twice for the same debt.
  for (const runId of carriedReminderRunIds) {
    await cancelWorkflow(runId);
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
    storeId: input.storeId,
    action: "invoice_issued",
    targetType: "invoice",
    targetId: invoiceId.toString(),
    summary: `Issued invoice ${invoice.number} to ${customer.name}`,
    metadata: {
      items: items.length,
      totalKobo: invoice.totalKobo,
      carriedBalanceKobo,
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
        tenantId,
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
  scope: StoreScope = null,
): Promise<
  | {
      items: Array<ReturnType<typeof serializeInvoice>>;
      summary: {
        invoiceCount: number;
        totalBilledKobo: number;
        totalCollectedKobo: number;
        openInvoices: number;
      };
      pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
        hasNext: boolean;
        hasPrev: boolean;
      };
    }
  | ServiceError
> => {
  if (query.storeId && !isStoreInScope(scope, query.storeId)) {
    return storeAccessDenied();
  }
  const tenantObjectId = new Types.ObjectId(tenantId);
  const filter: Record<string, unknown> = {
    tenantId: tenantObjectId,
    ...scopeStoreFilter(scope),
  };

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
    {
      $match: {
        tenantId: tenantObjectId,
        status: { $ne: "void" },
        ...scopeStoreFilter(scope),
      },
    },
    {
      $group: {
        _id: null,
        totalBilledKobo: {
          $sum: {
            $subtract: [
              "$totalKobo",
              { $ifNull: ["$carriedBalanceKobo", 0] },
            ],
          },
        },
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
  scope: StoreScope = null,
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
  if (!invoice || !isStoreInScope(scope, invoice.storeId.toString())) {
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
  scope: StoreScope = null,
): Promise<{ success: true; token: string; payUrl: string } | ServiceError> => {
  if (!Types.ObjectId.isValid(invoiceId)) {
    return { success: false, status: 400, message: "Invalid invoice." };
  }
  const invoice = await invoiceModel.findOne({
    _id: new Types.ObjectId(invoiceId),
    tenantId: new Types.ObjectId(tenantId),
  });
  if (!invoice || !isStoreInScope(scope, invoice.storeId.toString())) {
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
  scope: StoreScope = null,
): Promise<{ success: true; message: string } | ServiceError> => {
  if (!Types.ObjectId.isValid(invoiceId)) {
    return { success: false, status: 400, message: "Invalid invoice." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const invoiceObjectId = new Types.ObjectId(invoiceId);
  const voidedAt = new Date();

  const outcome = await runInTransaction<
    | { kind: "error"; error: ServiceError }
    | { kind: "already_void" }
    | { kind: "voided"; invoice: IInvoice }
  >(async (session) => {
    // Re-read and validate inside the transaction: a concurrent carry or
    // payment may have changed the bill since it was loaded, and stock
    // restoration must commit (or abort) with the status change.
    const fresh = await invoiceModel
      .findOne({ _id: invoiceObjectId, tenantId: tenantObjectId })
      .session(session ?? null);
    if (!fresh || !isStoreInScope(scope, fresh.storeId.toString())) {
      return {
        kind: "error",
        error: { success: false, status: 404, message: "Invoice not found." },
      };
    }
    if (fresh.status === "void") return { kind: "already_void" };
    if (fresh.status === "carried") {
      return {
        kind: "error",
        error: {
          success: false,
          status: 409,
          message:
            "This bill's balance was carried into a newer bill. Cancel that newer bill instead.",
        },
      };
    }
    if ((fresh.carriedOutKobo ?? 0) > 0) {
      return {
        kind: "error",
        error: {
          success: false,
          status: 409,
          message:
            "Part of this bill's balance was carried into a newer bill. Cancel that newer bill first.",
        },
      };
    }
    if (fresh.amountPaidKobo > 0) {
      return {
        kind: "error",
        error: {
          success: false,
          status: 409,
          message: "A paid invoice cannot be voided.",
        },
      };
    }

    if (fresh.stockAppliedAt) {
      const products = await productModel
        .find({
          _id: { $in: fresh.items.map((item: InvoiceItem) => item.productId) },
          tenantId: tenantObjectId,
        })
        .session(session ?? null);
      const byId = new Map(
        products.map((product) => [product._id.toString(), product]),
      );
      const moves = fresh.items.flatMap((item: InvoiceItem) => {
        const product = byId.get(item.productId.toString());
        return product
          ? [
              {
                product,
                variantKey:
                  item.variantKey ?? product.variants[0]?.key ?? "default",
                quantity: -item.quantity,
              },
            ]
          : [];
      });
      const restored = await applyStockMoves({
        moves,
        storeId: fresh.storeId.toString(),
        tenantId: tenantObjectId,
        session,
      });
      if (!restored.success) {
        return { kind: "error", error: restored };
      }
    }

    fresh.status = "void";
    fresh.stockAppliedAt = undefined;
    fresh.events.push({
      type: "void",
      message: "Invoice cancelled; deducted stock was returned",
      actorId: new Types.ObjectId(userId),
      createdAt: voidedAt,
    });
    await fresh.save(txOptions(session));

    // Cancelling the bill that carried older balances gives those balances back
    // to the bills they came from, so no debt disappears with the cancellation.
    for (const source of fresh.carriedFrom ?? []) {
      const sourceInvoice = await invoiceModel
        .findOne({
          _id: source.invoiceId,
          tenantId: tenantObjectId,
        })
        .session(session ?? null);
      if (!sourceInvoice) continue;
      // A source that was later cancelled (after a refund reopened it) must
      // stay cancelled rather than come back to life.
      if (sourceInvoice.status === "void" || sourceInvoice.status === "draft") {
        continue;
      }
      const carriedOutKobo = Math.max(
        0,
        (sourceInvoice.carriedOutKobo ?? 0) - source.amountKobo,
      );
      sourceInvoice.carriedOutKobo = carriedOutKobo;
      sourceInvoice.balanceKobo = invoiceBalanceKobo({
        totalKobo: sourceInvoice.totalKobo,
        amountPaidKobo: sourceInvoice.amountPaidKobo,
        carriedOutKobo,
      });
      sourceInvoice.status = nextInvoiceStatus({
        totalKobo: sourceInvoice.totalKobo,
        amountPaidKobo: sourceInvoice.amountPaidKobo,
        carriedOutKobo,
      });
      sourceInvoice.events.push({
        type: "carried_back",
        message: `Balance restored after ${fresh.number} was cancelled`,
        amountKobo: source.amountKobo,
        createdAt: voidedAt,
      });
      await sourceInvoice.save(txOptions(session));
    }

    return { kind: "voided", invoice: fresh };
  });

  if (outcome.kind === "error") return outcome.error;
  if (outcome.kind === "already_void") {
    return { success: true, message: "Invoice already void." };
  }

  const voided = outcome.invoice;
  await logLocationActivity({
    tenantId,
    storeId: voided.storeId.toString(),
    actorId: userId,
    type: "adjustment",
    message: `Invoice ${voided.number} was voided`,
    metadata: { invoiceId: voided._id.toString() },
  });
  await recordAudit({
    tenantId,
    actorId: userId,
    storeId: voided.storeId.toString(),
    action: "invoice_voided",
    targetType: "invoice",
    targetId: voided._id.toString(),
    summary: `Voided invoice ${voided.number}`,
    metadata: {
      totalKobo: voided.totalKobo,
      paidKobo: voided.amountPaidKobo,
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
    target.balanceKobo = invoiceBalanceKobo({
      totalKobo: target.totalKobo,
      amountPaidKobo: target.amountPaidKobo,
      carriedOutKobo: target.carriedOutKobo ?? 0,
    });
    target.status = nextInvoiceStatus({
      totalKobo: target.totalKobo,
      amountPaidKobo: target.amountPaidKobo,
      carriedOutKobo: target.carriedOutKobo ?? 0,
    });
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
    }
    if (
      target.balanceKobo <= 0 &&
      target.reminderWorkflowRunId &&
      !reminderWorkflowRunIds.includes(target.reminderWorkflowRunId)
    ) {
      reminderWorkflowRunIds.push(target.reminderWorkflowRunId);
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
