import { Types } from "mongoose";
import type { z } from "zod";
import customerModel from "../models/customer.model.js";
import { recordAudit } from "./audit.service.js";
import { refreshCatalogueIndex } from "./catalogue-index.service.js";
import {
  scopeStoreFilter,
  type StoreScope,
} from "../libs/store-scope.js";
import invoiceModel from "../models/invoice.model.js";
import { customerStatementUrl } from "../libs/customer-statement-token.js";
import type {
  createCustomerSchema,
  listCustomersQuerySchema,
  updateCustomerSchema,
} from "../libs/validations.js";

type ServiceError = { success: false; status: number; message: string };

const OPEN_INVOICE_STATUSES = ["sent", "partial"];

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const listCustomersService = async (
  tenantId: string,
  query: z.infer<typeof listCustomersQuerySchema>,
  scope: StoreScope = null,
) => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const filter: Record<string, unknown> = {
    tenantId: tenantObjectId,
    isActive: true,
  };

  if (query.search) {
    const pattern = escapeRegex(query.search);
    filter.$or = [
      { name: { $regex: pattern, $options: "i" } },
      { phone: { $regex: pattern, $options: "i" } },
      { email: { $regex: pattern, $options: "i" } },
    ];
  }

  if (query.profile) {
    filter.priceProfile = query.profile;
  }

  // Balance is derived from invoices, so resolve the matching customer ids
  // first and keep the filter in the database query (pagination stays correct).
  if (query.balance !== "all") {
    const owingIds = await invoiceModel.distinct("customerId", {
      tenantId: tenantObjectId,
      customerId: { $ne: null },
      status: { $in: OPEN_INVOICE_STATUSES },
      ...scopeStoreFilter(scope),
    });
    filter._id =
      query.balance === "owing" ? { $in: owingIds } : { $nin: owingIds };
  }

  const [customers, total] = await Promise.all([
    customerModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    customerModel.countDocuments(filter),
  ]);

  const customerIds = customers.map((customer) => customer._id);
  const balances = customerIds.length
    ? await invoiceModel.aggregate<{
        _id: Types.ObjectId;
        balanceKobo: number;
        openInvoices: number;
      }>([
        {
          $match: {
            tenantId: tenantObjectId,
            customerId: { $in: customerIds },
            status: { $in: OPEN_INVOICE_STATUSES },
            ...scopeStoreFilter(scope),
          },
        },
        {
          $group: {
            _id: "$customerId",
            balanceKobo: { $sum: "$balanceKobo" },
            openInvoices: { $sum: 1 },
          },
        },
      ])
    : [];
  const balanceById = new Map(
    balances.map((row) => [row._id.toString(), row]),
  );

  const [invoiceSummary, creditSummary, totalCustomers, profileRows] =
    await Promise.all([
      invoiceModel.aggregate<{ balanceKobo: number; openInvoices: number }>([
        {
          $match: {
            tenantId: tenantObjectId,
            status: { $in: OPEN_INVOICE_STATUSES },
            ...scopeStoreFilter(scope),
          },
        },
        {
          $group: {
            _id: null,
            balanceKobo: { $sum: "$balanceKobo" },
            openInvoices: { $sum: 1 },
          },
        },
      ]),
      customerModel.aggregate<{ creditKobo: number }>([
        { $match: { tenantId: tenantObjectId, isActive: true } },
        { $group: { _id: null, creditKobo: { $sum: "$creditBalanceKobo" } } },
      ]),
      customerModel.countDocuments({
        tenantId: tenantObjectId,
        isActive: true,
      }),
      customerModel.aggregate<{ _id: string; count: number }>([
        { $match: { tenantId: tenantObjectId, isActive: true } },
        { $group: { _id: "$priceProfile", count: { $sum: 1 } } },
      ]),
    ]);

  const profileCounts = { retail: 0, semiWholesale: 0, bulkImporter: 0 };
  for (const row of profileRows) {
    if (row._id in profileCounts) {
      profileCounts[row._id as keyof typeof profileCounts] = row.count;
    }
  }

  const totalPages = Math.ceil(total / query.limit);
  return {
    items: customers.map((customer) => {
      const balance = balanceById.get(customer._id.toString());
      return {
        _id: customer._id.toString(),
        name: customer.name,
        phone: customer.phone,
        email: customer.email ?? null,
        priceProfile: customer.priceProfile,
        creditLimitKobo: customer.creditLimitKobo ?? null,
        creditBalanceKobo: customer.creditBalanceKobo ?? 0,
        balanceKobo: balance?.balanceKobo ?? 0,
        openInvoices: balance?.openInvoices ?? 0,
        createdAt: customer.createdAt,
      };
    }),
    summary: {
      totalCustomers,
      totalOwedKobo: invoiceSummary[0]?.balanceKobo ?? 0,
      openInvoices: invoiceSummary[0]?.openInvoices ?? 0,
      totalCreditKobo: creditSummary[0]?.creditKobo ?? 0,
      profileCounts,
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

export const getReceivablesAgingService = async (
  tenantId: string,
  scope: StoreScope = null,
) => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const now = new Date();

  const rows = await invoiceModel.aggregate<{
    _id: { customerId: Types.ObjectId | null; bucket: string };
    amountKobo: number;
    name: string;
    phone: string;
    oldest: Date;
  }>([
    {
      $match: {
        tenantId: tenantObjectId,
        status: { $in: ["sent", "partial"] },
        balanceKobo: { $gt: 0 },
        ...scopeStoreFilter(scope),
      },
    },
    {
      $project: {
        customerId: 1,
        name: "$customerSnapshot.name",
        phone: "$customerSnapshot.phone",
        balanceKobo: 1,
        basis: { $ifNull: ["$dueDate", "$createdAt"] },
      },
    },
    {
      $addFields: {
        overdueDays: {
          $max: [
            0,
            { $divide: [{ $subtract: [now, "$basis"] }, 86_400_000] },
          ],
        },
      },
    },
    {
      $addFields: {
        bucket: {
          $switch: {
            branches: [
              { case: { $lte: ["$overdueDays", 0] }, then: "currentKobo" },
              { case: { $lte: ["$overdueDays", 30] }, then: "days1to30Kobo" },
              { case: { $lte: ["$overdueDays", 60] }, then: "days31to60Kobo" },
            ],
            default: "days61PlusKobo",
          },
        },
      },
    },
    {
      $group: {
        _id: { customerId: "$customerId", bucket: "$bucket" },
        amountKobo: { $sum: "$balanceKobo" },
        name: { $first: "$name" },
        phone: { $first: "$phone" },
        oldest: { $min: "$basis" },
      },
    },
  ]);

  const emptyBuckets = () => ({
    currentKobo: 0,
    days1to30Kobo: 0,
    days31to60Kobo: 0,
    days61PlusKobo: 0,
  });
  const customers = new Map<
    string,
    {
      customerId: string;
      name: string;
      phone: string;
      totalKobo: number;
      oldestDate: Date;
    } & ReturnType<typeof emptyBuckets>
  >();
  const totals = emptyBuckets();

  for (const row of rows) {
    const key = row._id.customerId?.toString() ?? "walk-in";
    const bucket = row._id.bucket as keyof ReturnType<typeof emptyBuckets>;
    const entry = customers.get(key) ?? {
      customerId: key,
      name: row.name || "Walk-in customer",
      phone: row.phone ?? "",
      totalKobo: 0,
      oldestDate: row.oldest,
      ...emptyBuckets(),
    };
    entry[bucket] += row.amountKobo;
    entry.totalKobo += row.amountKobo;
    if (row.oldest < entry.oldestDate) entry.oldestDate = row.oldest;
    totals[bucket] += row.amountKobo;
    customers.set(key, entry);
  }

  return {
    totals: {
      ...totals,
      totalKobo: Object.values(totals).reduce((sum, value) => sum + value, 0),
      customersOwing: customers.size,
    },
    customers: [...customers.values()].sort(
      (a, b) =>
        b.days61PlusKobo - a.days61PlusKobo ||
        b.days31to60Kobo - a.days31to60Kobo ||
        b.totalKobo - a.totalKobo,
    ),
  };
};

export const createCustomerService = async (
  tenantId: string,
  userId: string,
  input: z.infer<typeof createCustomerSchema>,
): Promise<
  | { success: true; customer: ReturnType<typeof serializeCustomer> }
  | ServiceError
> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const duplicate = await customerModel.exists({
    tenantId: tenantObjectId,
    phone: input.phone,
    isActive: true,
  });
  if (duplicate) {
    return {
      success: false,
      status: 409,
      message: "A customer with this phone number already exists.",
    };
  }

  const customer = await customerModel.create({
    ...input,
    tenantId: tenantObjectId,
    createdBy: new Types.ObjectId(userId),
  });

  await recordAudit({
    tenantId,
    actorId: userId,
    action: "customer_created",
    targetType: "customer",
    targetId: customer._id.toString(),
    summary: `Added customer ${customer.name}`,
  });
  void refreshCatalogueIndex({
    tenantId,
    kind: "customer",
    id: customer._id.toString(),
  });

  return { success: true, customer: serializeCustomer(customer) };
};

const serializeCustomer = (customer: {
  _id: Types.ObjectId;
  name: string;
  phone: string;
  email?: string;
  notes?: string;
  priceProfile: string;
  creditLimitKobo?: number | null;
  creditBalanceKobo?: number;
  createdAt?: Date;
  updatedAt?: Date;
}) => ({
  _id: customer._id.toString(),
  name: customer.name,
  phone: customer.phone,
  email: customer.email ?? null,
  notes: customer.notes ?? null,
  priceProfile: customer.priceProfile,
  creditLimitKobo: customer.creditLimitKobo ?? null,
  creditBalanceKobo: customer.creditBalanceKobo ?? 0,
  createdAt: customer.createdAt,
  updatedAt: customer.updatedAt,
});

export const getCustomerService = async (
  tenantId: string,
  customerId: string,
  scope: StoreScope = null,
): Promise<
  | {
      success: true;
      customer: ReturnType<typeof serializeCustomer> & {
        balanceKobo: number;
        openInvoices: number;
      };
      invoices: Array<Record<string, unknown>>;
      statementUrl: string;
    }
  | ServiceError
> => {
  if (!Types.ObjectId.isValid(customerId)) {
    return { success: false, status: 400, message: "Invalid customer." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const customer = await customerModel.findOne({
    _id: new Types.ObjectId(customerId),
    tenantId: tenantObjectId,
    isActive: true,
  });
  if (!customer) {
    return { success: false, status: 404, message: "Customer not found." };
  }

  const [invoices, balanceRows] = await Promise.all([
    invoiceModel
      .find({
        tenantId: tenantObjectId,
        customerId: customer._id,
        status: { $ne: "void" },
        ...scopeStoreFilter(scope),
      })
      .select(
        "number status totalKobo carriedOutKobo amountPaidKobo balanceKobo dueDate createdAt sentAt",
      )
      .sort({ createdAt: -1 })
      .limit(30)
      .lean(),
    invoiceModel.aggregate<{ balanceKobo: number; openInvoices: number }>([
      {
        $match: {
          tenantId: tenantObjectId,
          customerId: customer._id,
          status: { $in: OPEN_INVOICE_STATUSES },
          ...scopeStoreFilter(scope),
        },
      },
      {
        $group: {
          _id: null,
          balanceKobo: { $sum: "$balanceKobo" },
          openInvoices: { $sum: 1 },
        },
      },
    ]),
  ]);
  const balance = balanceRows[0];

  return {
    success: true,
    customer: {
      ...serializeCustomer(customer),
      balanceKobo: balance?.balanceKobo ?? 0,
      openInvoices: balance?.openInvoices ?? 0,
    },
    invoices: invoices.map((invoice) => ({
      _id: invoice._id.toString(),
      number: invoice.number,
      status: invoice.status,
      totalKobo: invoice.totalKobo,
      carriedOutKobo: invoice.carriedOutKobo ?? 0,
      amountPaidKobo: invoice.amountPaidKobo,
      balanceKobo: invoice.balanceKobo,
      dueDate: invoice.dueDate ?? null,
      sentAt: invoice.sentAt ?? null,
      createdAt: invoice.createdAt,
    })),
    // Statement links cover the whole customer across locations, so only an
    // unrestricted viewer receives one.
    statementUrl:
      scope === null
        ? customerStatementUrl(
            customer._id.toString(),
            customer.statementTokenVersion ?? 0,
          )
        : "",
  };
};

export const updateCustomerService = async (
  tenantId: string,
  customerId: string,
  input: z.infer<typeof updateCustomerSchema>,
  actorId?: string,
): Promise<
  | { success: true; customer: ReturnType<typeof serializeCustomer> }
  | ServiceError
> => {
  if (!Types.ObjectId.isValid(customerId)) {
    return { success: false, status: 400, message: "Invalid customer." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  if (input.phone) {
    const duplicate = await customerModel.exists({
      tenantId: tenantObjectId,
      phone: input.phone,
      isActive: true,
      _id: { $ne: new Types.ObjectId(customerId) },
    });
    if (duplicate) {
      return {
        success: false,
        status: 409,
        message: "A customer with this phone number already exists.",
      };
    }
  }

  const customer = await customerModel.findOneAndUpdate(
    { _id: new Types.ObjectId(customerId), tenantId: tenantObjectId },
    { $set: input },
    { returnDocument: "after", runValidators: true },
  );
  if (!customer) {
    return { success: false, status: 404, message: "Customer not found." };
  }

  await recordAudit({
    tenantId,
    actorId,
    action: "customer_updated",
    targetType: "customer",
    targetId: customerId,
    summary: `Updated customer ${customer.name}`,
    metadata: { fields: Object.keys(input).join(", ") },
  });
  void refreshCatalogueIndex({ tenantId, kind: "customer", id: customerId });

  return { success: true, customer: serializeCustomer(customer) };
};

export const rotateCustomerStatementLinkService = async (
  tenantId: string,
  customerId: string,
  actorId?: string,
  scope: StoreScope = null,
): Promise<{ success: true; statementUrl: string } | ServiceError> => {
  if (!Types.ObjectId.isValid(customerId)) {
    return { success: false, status: 400, message: "Invalid customer." };
  }
  if (scope !== null) {
    return {
      success: false,
      status: 403,
      message: "Only the owner can reset a customer statement link.",
    };
  }

  const customer = await customerModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(customerId),
      tenantId: new Types.ObjectId(tenantId),
      isActive: true,
    },
    { $inc: { statementTokenVersion: 1 } },
    { returnDocument: "after" },
  );
  if (!customer) {
    return { success: false, status: 404, message: "Customer not found." };
  }

  await recordAudit({
    tenantId,
    actorId,
    action: "customer_updated",
    targetType: "customer",
    targetId: customerId,
    summary: `Reset statement link for ${customer.name}`,
    metadata: { field: "statementTokenVersion" },
  });

  return {
    success: true,
    statementUrl: customerStatementUrl(
      customer._id.toString(),
      customer.statementTokenVersion ?? 0,
    ),
  };
};

export const deleteCustomerService = async (
  tenantId: string,
  customerId: string,
  actorId?: string,
  scope: StoreScope = null,
): Promise<{ success: true; message: string } | ServiceError> => {
  if (!Types.ObjectId.isValid(customerId)) {
    return { success: false, status: 400, message: "Invalid customer." };
  }
  if (scope !== null) {
    return {
      success: false,
      status: 403,
      message: "Only the owner can remove a customer.",
    };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const objectId = new Types.ObjectId(customerId);
  const customer = await customerModel.findOne({
    _id: objectId,
    tenantId: tenantObjectId,
    isActive: true,
  });
  if (!customer) {
    return { success: false, status: 404, message: "Customer not found." };
  }

  const openInvoices = await invoiceModel.countDocuments({
    tenantId: tenantObjectId,
    customerId: objectId,
    status: { $in: OPEN_INVOICE_STATUSES },
  });
  if (openInvoices > 0) {
    return {
      success: false,
      status: 409,
      message:
        "This customer still has unpaid invoices. Settle them before removing the customer.",
    };
  }

  // Soft delete: invoices keep the customer snapshot.
  customer.isActive = false;
  await customer.save();
  void refreshCatalogueIndex({ tenantId, kind: "customer", id: customerId });

  await recordAudit({
    tenantId,
    actorId,
    action: "customer_deleted",
    targetType: "customer",
    targetId: customerId,
    summary: `Removed customer ${customer.name}`,
  });

  return { success: true, message: "Customer removed." };
};
