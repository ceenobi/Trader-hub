import { Types } from "mongoose";
import type { z } from "zod";
import {
  getRangeBucketKey,
  getRangeCurrentKey,
  getRangeSeries,
  getRangeWindow,
  LAGOS_OFFSET_MS,
  startOfLagosDay,
  startOfLagosMonth,
} from "../libs/payment-metrics.js";
import type { PaymentRange } from "../libs/payment-metrics.js";
import {
  createInvoiceToken,
  publicApiUrl,
} from "../libs/invoice-token.js";
import type { listPaymentsQuerySchema } from "../libs/validations.js";
import type { PaymentDispute, PaymentRefund } from "../types/invoice.js";
import customerModel from "../models/customer.model.js";
import invoiceModel from "../models/invoice.model.js";
import paymentModel from "../models/payment.model.js";
import storeModel from "../models/store.model.js";
import authUserModel from "../models/auth-user.model.js";
import {
  isStoreInScope,
  scopeStoreFilter,
  storeAccessDenied,
  type StoreScope,
} from "../libs/store-scope.js";

type ServiceError = { success: false; status: number; message: string };

type PaymentRow = {
  _id: Types.ObjectId;
  tenantId: Types.ObjectId;
  invoiceId: Types.ObjectId;
  customerId?: Types.ObjectId;
  provider: "paystack" | "cash" | "manual";
  reference: string;
  amountKobo: number;
  status: "pending" | "succeeded" | "failed" | "reversed";
  channel?: string;
  paidAt?: Date;
  dispute?: PaymentDispute;
  refundedKobo?: number;
  refunds?: PaymentRefund[];
  recordedBy?: Types.ObjectId;
  note?: string;
  createdAt: Date;
};

type InvoiceRow = {
  _id: Types.ObjectId;
  number: string;
  customerSnapshot: { name: string; phone: string; email?: string };
  status: string;
  totalKobo: number;
  amountPaidKobo: number;
  balanceKobo: number;
  storeId: Types.ObjectId;
  tokenVersion: number;
};

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getInvoiceMap = async (
  tenantId: Types.ObjectId,
  invoiceIds: Types.ObjectId[],
) => {
  if (invoiceIds.length === 0) return new Map<string, InvoiceRow>();
  const invoices = (await invoiceModel
    .find({ _id: { $in: invoiceIds }, tenantId })
    .select(
      "number customerSnapshot status totalKobo amountPaidKobo balanceKobo storeId tokenVersion",
    )
    .lean()) as unknown as InvoiceRow[];
  return new Map(invoices.map((invoice) => [invoice._id.toString(), invoice]));
};

const getUserMap = async (userIds: Types.ObjectId[]) => {
  if (userIds.length === 0) return new Map<string, string>();
  const users = await authUserModel
    .find({ _id: { $in: userIds } })
    .select("name")
    .lean();
  return new Map(
    users.map((user) => [
      (user as unknown as { _id: Types.ObjectId })._id.toString(),
      (user as unknown as { name: string }).name,
    ]),
  );
};

const serializePayment = ({
  payment,
  invoice,
  recordedBy,
}: {
  payment: PaymentRow;
  invoice?: InvoiceRow;
  recordedBy?: string;
}) => ({
  _id: payment._id.toString(),
  reference: payment.reference,
  provider: payment.provider,
  status: payment.status,
  amountKobo: payment.amountKobo,
  channel: payment.channel ?? null,
  note: payment.note ?? null,
  paidAt: payment.paidAt ?? null,
  createdAt: payment.createdAt,
  recordedBy: recordedBy ?? null,
  dispute: payment.dispute
    ? {
        disputeId: payment.dispute.disputeId,
        status: payment.dispute.status,
        outcome: payment.dispute.outcome,
        reason: payment.dispute.reason ?? null,
        amountKobo: payment.dispute.amountKobo,
        resolvedAt: payment.dispute.resolvedAt ?? null,
      }
    : null,
  refundedKobo: payment.refundedKobo ?? 0,
  refundableKobo: Math.max(
    0,
    payment.amountKobo - (payment.refundedKobo ?? 0),
  ),
  refunds: (payment.refunds ?? []).map((refund) => ({
    amountKobo: refund.amountKobo,
    method: refund.method,
    note: refund.note ?? null,
    createdAt: refund.createdAt,
  })),
  invoice: invoice
    ? {
        _id: invoice._id.toString(),
        number: invoice.number,
        status: invoice.status,
        totalKobo: invoice.totalKobo,
        amountPaidKobo: invoice.amountPaidKobo,
        balanceKobo: invoice.balanceKobo,
        customerName: invoice.customerSnapshot.name,
        customerPhone: invoice.customerSnapshot.phone,
      }
    : null,
});

export const listPaymentsService = async (
  tenantId: string,
  query: z.infer<typeof listPaymentsQuerySchema>,
  scope: StoreScope = null,
): Promise<
  | {
      items: Array<ReturnType<typeof serializePayment>>;
      summary: {
        todayKobo: number;
        todayCount: number;
        monthKobo: number;
        totalKobo: number;
        succeededCount: number;
        pendingCount: number;
        failedCount: number;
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

  const filter: Record<string, unknown> = { tenantId: tenantObjectId };
  if (query.status) filter.status = query.status;
  if (query.provider) filter.provider = query.provider;
  const scopeInvoiceIds =
    scope === null
      ? null
      : await invoiceModel.distinct("_id", {
          tenantId: tenantObjectId,
          ...scopeStoreFilter(scope),
        });
  if (query.storeId) {
    // Payments belong to an invoice, and the invoice knows where it was
    // issued, so resolve the store's invoices first.
    const invoiceIds = await invoiceModel.distinct("_id", {
      tenantId: tenantObjectId,
      storeId: new Types.ObjectId(query.storeId),
    });
    filter.invoiceId = { $in: invoiceIds };
  } else if (scopeInvoiceIds !== null) {
    filter.invoiceId = { $in: scopeInvoiceIds };
  }
  if (query.from || query.to) {
    filter.createdAt = {
      ...(query.from && { $gte: query.from }),
      ...(query.to && { $lte: query.to }),
    };
  }
  if (query.search) {
    const pattern = escapeRegex(query.search);
    const [invoices, customers] = await Promise.all([
      invoiceModel
        .find({
          tenantId: tenantObjectId,
          $or: [
            { number: { $regex: pattern, $options: "i" } },
            { "customerSnapshot.name": { $regex: pattern, $options: "i" } },
            { "customerSnapshot.phone": { $regex: pattern, $options: "i" } },
          ],
        })
        .select("_id")
        .limit(200)
        .lean(),
      customerModel
        .find({
          tenantId: tenantObjectId,
          $or: [
            { name: { $regex: pattern, $options: "i" } },
            { phone: { $regex: pattern, $options: "i" } },
            { email: { $regex: pattern, $options: "i" } },
          ],
        })
        .select("_id")
        .limit(200)
        .lean(),
    ]);
    filter.$or = [
      { reference: { $regex: pattern, $options: "i" } },
      {
        invoiceId: {
          $in: invoices.map((row) => (row as unknown as { _id: Types.ObjectId })._id),
        },
      },
      {
        customerId: {
          $in: customers.map((row) => (row as unknown as { _id: Types.ObjectId })._id),
        },
      },
    ];
  }

  // UTC day buckets, matching MongoDB's $dateToString default.
  const [paymentsRaw, total, summaryRows] = await Promise.all([
    paymentModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    paymentModel.countDocuments(filter),
    paymentModel.aggregate<{
      totalKobo: number;
      succeededCount: number;
      pendingCount: number;
      failedCount: number;
      todayKobo: number;
      todayCount: number;
      monthKobo: number;
      todayPaystackKobo: number;
      todayCashKobo: number;
      todayManualKobo: number;
    }>([
      {
        $match: {
          tenantId: tenantObjectId,
          ...(scopeInvoiceIds !== null && {
            invoiceId: { $in: scopeInvoiceIds },
          }),
        },
      },
      {
        $addFields: {
          when: { $ifNull: ["$paidAt", "$createdAt"] },
          // Refunded money is no longer revenue.
          netKobo: {
            $subtract: ["$amountKobo", { $ifNull: ["$refundedKobo", 0] }],
          },
        },
      },
      {
        $group: {
          _id: null,
          totalKobo: {
            $sum: {
              $cond: [{ $eq: ["$status", "succeeded"] }, "$netKobo", 0],
            },
          },
          succeededCount: {
            $sum: { $cond: [{ $eq: ["$status", "succeeded"] }, 1, 0] },
          },
          pendingCount: {
            $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
          },
          failedCount: {
            $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] },
          },
          todayKobo: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "succeeded"] },
                    { $gte: ["$when", startOfLagosDay(new Date())] },
                  ],
                },
                "$netKobo",
                0,
              ],
            },
          },
          todayCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "succeeded"] },
                    { $gte: ["$when", startOfLagosDay(new Date())] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          monthKobo: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "succeeded"] },
                    { $gte: ["$when", startOfLagosMonth(new Date())] },
                  ],
                },
                "$netKobo",
                0,
              ],
            },
          },
        },
      },
    ]),
  ]);

  const payments = paymentsRaw as unknown as PaymentRow[];
  const [invoiceById, userById] = await Promise.all([
    getInvoiceMap(
      tenantObjectId,
      payments.map((payment) => payment.invoiceId),
    ),
    getUserMap(
      payments.flatMap((payment) =>
        payment.recordedBy ? [payment.recordedBy] : [],
      ),
    ),
  ]);

  const summary = summaryRows[0];
  const totalPages = Math.ceil(total / query.limit);

  return {
    items: payments.map((payment) =>
      serializePayment({
        payment,
        invoice: invoiceById.get(payment.invoiceId.toString()),
        recordedBy: payment.recordedBy
          ? userById.get(payment.recordedBy.toString())
          : undefined,
      }),
    ),
    summary: {
      todayKobo: summary?.todayKobo ?? 0,
      todayCount: summary?.todayCount ?? 0,
      monthKobo: summary?.monthKobo ?? 0,
      totalKobo: summary?.totalKobo ?? 0,
      succeededCount: summary?.succeededCount ?? 0,
      pendingCount: summary?.pendingCount ?? 0,
      failedCount: summary?.failedCount ?? 0,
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

export type PaymentRangeSummary = {
  range: PaymentRange;
  rangeKobo: number;
  rangeCount: number;
  previousKobo: number;
  currentKey: string;
  byProvider: Record<"paystack" | "cash" | "manual", number>;
  series: Array<{ key: string; label: string; amountKobo: number }>;
};

/**
 * Dashboard figures for the selected period. The aggregation shifts timestamps
 * by the Lagos offset so buckets follow the trader's calendar day, not UTC.
 */
export const getPaymentRangeSummaryService = async (
  tenantId: string,
  range: PaymentRange,
  scope: StoreScope = null,
): Promise<PaymentRangeSummary> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const scopeInvoiceIds =
    scope === null
      ? null
      : await invoiceModel.distinct("_id", {
          tenantId: tenantObjectId,
          ...scopeStoreFilter(scope),
        });
  const now = new Date();
  const window = getRangeWindow(range, now);
  const bucketExpression = {
    $dateToString: {
      format: range === "today" ? "%H" : "%Y-%m-%d",
      date: { $add: ["$when", LAGOS_OFFSET_MS] },
    },
  };

  const rows = await paymentModel.aggregate<{
    _id: { previous: boolean; bucket: string; provider: string };
    amountKobo: number;
    count: number;
  }>([
    {
      $match: {
        tenantId: tenantObjectId,
        status: "succeeded",
        ...(scopeInvoiceIds !== null && {
          invoiceId: { $in: scopeInvoiceIds },
        }),
        $or: [
          { paidAt: { $gte: window.previousStart } },
          { paidAt: null, createdAt: { $gte: window.previousStart } },
        ],
      },
    },
    {
      $addFields: {
        when: { $ifNull: ["$paidAt", "$createdAt"] },
        netKobo: {
          $subtract: ["$amountKobo", { $ifNull: ["$refundedKobo", 0] }],
        },
      },
    },
    {
      $group: {
        _id: {
          previous: { $lt: ["$when", window.start] },
          bucket: bucketExpression,
          provider: "$provider",
        },
        amountKobo: { $sum: "$netKobo" },
        count: { $sum: 1 },
      },
    },
  ]);

  let rangeKobo = 0;
  let rangeCount = 0;
  let previousKobo = 0;
  const byProvider: PaymentRangeSummary["byProvider"] = {
    paystack: 0,
    cash: 0,
    manual: 0,
  };
  const bucketTotals = new Map<string, number>();

  for (const row of rows) {
    if (row._id.previous) {
      previousKobo += row.amountKobo;
      continue;
    }
    rangeKobo += row.amountKobo;
    rangeCount += row.count;
    if (row._id.provider in byProvider) {
      byProvider[row._id.provider as keyof typeof byProvider] +=
        row.amountKobo;
    }
    const key = getRangeBucketKey(range, row._id.bucket);
    bucketTotals.set(key, (bucketTotals.get(key) ?? 0) + row.amountKobo);
  }

  return {
    range,
    rangeKobo,
    rangeCount,
    previousKobo,
    currentKey: getRangeCurrentKey(range, now),
    byProvider,
    series: getRangeSeries(range, now).map((point) => ({
      ...point,
      amountKobo: bucketTotals.get(point.key) ?? 0,
    })),
  };
};

export type PaymentReceiptData = {
  reference: string;
  provider: string;
  status: string;
  amountKobo: number;
  channel?: string;
  paidAt?: Date;
  createdAt: Date;
  invoiceNumber: string;
  invoiceStatus: string;
  invoiceBalanceKobo: number;
  customerName: string;
  customerPhone: string;
  businessName: string;
  businessLocation: string;
  refundedKobo: number;
};

const loadPaymentContext = async (
  tenantId: string,
  paymentId: string,
  scope: StoreScope = null,
) => {
  if (!Types.ObjectId.isValid(paymentId)) {
    return {
      ok: false as const,
      status: 400,
      message: "Invalid payment.",
    };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const payment = (await paymentModel
    .findOne({ _id: new Types.ObjectId(paymentId), tenantId: tenantObjectId })
    .lean()) as unknown as PaymentRow | null;
  if (!payment) {
    return {
      ok: false as const,
      status: 404,
      message: "Payment not found.",
    };
  }

  const invoice = (await invoiceModel
    .findOne({ _id: payment.invoiceId, tenantId: tenantObjectId })
    .select(
      "number customerSnapshot status totalKobo amountPaidKobo balanceKobo storeId tokenVersion",
    )
    .lean()) as unknown as InvoiceRow | null;
  if (
    scope !== null &&
    (!invoice || !isStoreInScope(scope, invoice.storeId.toString()))
  ) {
    return {
      ok: false as const,
      status: 404,
      message: "Payment not found.",
    };
  }
  const store = invoice
    ? await storeModel
        .findById(invoice.storeId)
        .select("businessName store.location")
        .lean()
    : null;
  const recordedBy = payment.recordedBy
    ? await authUserModel.findById(payment.recordedBy).select("name").lean()
    : null;

  return { ok: true as const, payment, invoice, store, recordedBy };
};

export const getPaymentService = async (
  tenantId: string,
  paymentId: string,
  scope: StoreScope = null,
): Promise<
  | {
      success: true;
      payment: ReturnType<typeof serializePayment> & {
        receipt: {
          pdfUrl: string;
          publicInvoiceUrl: string | null;
          shareText: string;
          whatsappUrl: string;
        };
        business: { name: string; location: string } | null;
      };
    }
  | ServiceError
> => {
  const context = await loadPaymentContext(tenantId, paymentId, scope);
  if (!context.ok) {
    return {
      success: false,
      status: context.status,
      message: context.message,
    };
  }

  const { payment, invoice, store, recordedBy } = context;
  const base = publicApiUrl().replace(/\/$/, "");
  const publicInvoiceUrl = invoice
    ? `${base}/pay/${createInvoiceToken(invoice._id.toString(), invoice.tokenVersion)}`
    : null;
  const shareText = invoice
    ? `Receipt ${payment.reference} - ${(payment.amountKobo / 100).toLocaleString("en-NG")} paid on invoice ${invoice.number}. View the bill: ${publicInvoiceUrl}`
    : `Receipt ${payment.reference} - ${(payment.amountKobo / 100).toLocaleString("en-NG")} paid.`;

  return {
    success: true,
    payment: {
      ...serializePayment({
        payment,
        invoice: invoice ?? undefined,
        recordedBy: (recordedBy as unknown as { name?: string } | null)?.name,
      }),
      business: store
        ? {
            name: (store as unknown as { businessName: string }).businessName,
            location: (store as unknown as { store: { location: string } })
              .store.location,
          }
        : null,
      receipt: {
        pdfUrl: `${base}/v1/payments/${payment._id.toString()}/receipt.pdf`,
        publicInvoiceUrl,
        shareText,
        whatsappUrl: `https://wa.me/?text=${encodeURIComponent(shareText)}`,
      },
    },
  };
};

export const getPaymentReceiptService = async (
  tenantId: string,
  paymentId: string,
  scope: StoreScope = null,
): Promise<{ success: true; data: PaymentReceiptData } | ServiceError> => {
  const context = await loadPaymentContext(tenantId, paymentId, scope);
  if (!context.ok) {
    return {
      success: false,
      status: context.status,
      message: context.message,
    };
  }

  const { payment, invoice, store } = context;
  return {
    success: true,
    data: {
      reference: payment.reference,
      provider: payment.provider,
      status: payment.status,
      amountKobo: payment.amountKobo,
      channel: payment.channel,
      paidAt: payment.paidAt,
      createdAt: payment.createdAt,
      invoiceNumber: invoice?.number ?? "—",
      invoiceStatus: invoice?.status ?? "unknown",
      invoiceBalanceKobo: invoice?.balanceKobo ?? 0,
      customerName: invoice?.customerSnapshot.name ?? "Customer",
      customerPhone: invoice?.customerSnapshot.phone ?? "",
      businessName:
        (store as unknown as { businessName?: string } | null)?.businessName ??
        "Ownashop business",
      businessLocation:
        (store as unknown as { store?: { location?: string } } | null)?.store
          ?.location ?? "",
      refundedKobo: payment.refundedKobo ?? 0,
    },
  };
};
