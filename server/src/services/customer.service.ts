import { Types } from "mongoose";
import type { z } from "zod";
import customerModel from "../models/customer.model.js";
import invoiceModel from "../models/invoice.model.js";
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
): Promise<
  | {
      success: true;
      customer: ReturnType<typeof serializeCustomer> & {
        balanceKobo: number;
        openInvoices: number;
      };
      invoices: Array<Record<string, unknown>>;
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
      })
      .select("number status totalKobo amountPaidKobo balanceKobo dueDate createdAt sentAt")
      .sort({ createdAt: -1 })
      .limit(30)
      .lean(),
    invoiceModel.aggregate<{ balanceKobo: number; openInvoices: number }>([
      {
        $match: {
          tenantId: tenantObjectId,
          customerId: customer._id,
          status: { $in: OPEN_INVOICE_STATUSES },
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
      amountPaidKobo: invoice.amountPaidKobo,
      balanceKobo: invoice.balanceKobo,
      dueDate: invoice.dueDate ?? null,
      sentAt: invoice.sentAt ?? null,
      createdAt: invoice.createdAt,
    })),
  };
};

export const updateCustomerService = async (
  tenantId: string,
  customerId: string,
  input: z.infer<typeof updateCustomerSchema>,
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

  return { success: true, customer: serializeCustomer(customer) };
};

export const deleteCustomerService = async (
  tenantId: string,
  customerId: string,
): Promise<{ success: true; message: string } | ServiceError> => {
  if (!Types.ObjectId.isValid(customerId)) {
    return { success: false, status: 400, message: "Invalid customer." };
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

  return { success: true, message: "Customer removed." };
};
