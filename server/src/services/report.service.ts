import { Types } from "mongoose";
import invoiceModel from "../models/invoice.model.js";
import paymentModel from "../models/payment.model.js";
import storeModel from "../models/store.model.js";
import { getRangeWindow } from "../libs/payment-metrics.js";
import type { PaymentRange } from "../libs/payment-metrics.js";
import {
  buildProfitReport,
  type ProfitGroupRow,
  type ProfitReport,
} from "../libs/profit-report.js";
import {
  scopeStoreFilter,
  type StoreScope,
} from "../libs/store-scope.js";

type GroupAggregate = {
  _id: { id: Types.ObjectId | null; label: string };
  units: number;
  revenueKobo: number;
  costedRevenueKobo: number;
  costKobo: number;
  invoiceIds: Types.ObjectId[];
};

const groupRows = (
  rows: GroupAggregate[],
  fallbackLabel = "Walk-in customer",
): ProfitGroupRow[] =>
  rows.map((row) => ({
    id: row._id.id?.toString() ?? "walk-in",
    label: row._id.label || fallbackLabel,
    units: row.units,
    revenueKobo: row.revenueKobo,
    costedRevenueKobo: row.costedRevenueKobo,
    costKobo: row.costKobo,
    profitKobo: row.costedRevenueKobo - row.costKobo,
    invoiceCount: row.invoiceIds.length,
  }));

/**
 * Profit actually earned on invoices in the window, from the cost snapshot
 * taken when each invoice was issued. A line without a snapshot still counts
 * in revenue but is left out of the margin, rather than treated as pure profit.
 */
export const getProfitReportService = async (
  tenantId: string,
  range: PaymentRange,
  scope: StoreScope = null,
): Promise<ProfitReport & { range: PaymentRange; from: Date; to: Date }> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const { start, end } = getRangeWindow(range);
  const match = {
    tenantId: tenantObjectId,
    status: { $ne: "void" as const },
    createdAt: { $gte: start, $lte: end },
    ...scopeStoreFilter(scope),
  };

  const groupStage = (id: unknown, label: unknown) => ({
    _id: { id, label },
    units: { $sum: "$items.quantity" },
    revenueKobo: { $sum: "$items.lineTotalKobo" },
    costedRevenueKobo: {
      $sum: {
        $cond: [
          { $ne: [{ $type: "$items.costUnitPriceKobo" }, "missing"] },
          "$items.lineTotalKobo",
          0,
        ],
      },
    },
    costKobo: {
      $sum: {
        $cond: [
          { $ne: [{ $type: "$items.costUnitPriceKobo" }, "missing"] },
          { $multiply: ["$items.costUnitPriceKobo", "$items.quantity"] },
          0,
        ],
      },
    },
    invoiceIds: { $addToSet: "$_id" },
  });

  const [productRows, customerRows, storeRowsRaw, stores, invoiceCount] =
    await Promise.all([
    invoiceModel.aggregate<GroupAggregate>([
      { $match: match },
      { $unwind: "$items" },
      {
        $group: groupStage("$items.productId", "$items.name"),
      },
      { $sort: { costedRevenueKobo: -1 } },
      { $limit: 50 },
    ]),
    invoiceModel.aggregate<GroupAggregate>([
      { $match: match },
      { $unwind: "$items" },
      {
        $group: groupStage("$customerId", "$customerSnapshot.name"),
      },
      { $sort: { costedRevenueKobo: -1 } },
      { $limit: 20 },
    ]),
    invoiceModel.aggregate<GroupAggregate>([
      { $match: match },
      { $unwind: "$items" },
      { $group: groupStage("$storeId", null) },
      { $sort: { costedRevenueKobo: -1 } },
    ]),
    storeModel
      .find(
        { tenantId: tenantObjectId, ...scopeStoreFilter(scope, "_id") },
        { "store.location": 1 },
      )
      .lean(),
    invoiceModel.countDocuments(match),
  ]);

  const storeNames = new Map(
    stores.map((store) => [store._id.toString(), store.store.location]),
  );
  const storeRows = storeRowsRaw.map((row) => ({
    ...row,
    _id: {
      ...row._id,
      label: row._id.id
        ? (storeNames.get(row._id.id.toString()) ?? "Deleted location")
        : "No location",
    },
  }));

  return {
    range,
    from: start,
    to: end,
    ...buildProfitReport(
      groupRows(productRows),
      groupRows(customerRows),
      invoiceCount,
      groupRows(storeRows, "Location"),
    ),
  };
};

export type CsvDataset = "invoices" | "payments";

/** Quotes a CSV field only when it contains a separator, quote, or newline. */
const csvField = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  const text =
    value instanceof Date ? value.toISOString() : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

const toCsv = (headers: string[], rows: unknown[][]): string =>
  [headers, ...rows].map((row) => row.map(csvField).join(",")).join("\r\n") +
  "\r\n";

const naira = (kobo: number | undefined): string =>
  kobo === undefined ? "" : (kobo / 100).toFixed(2);

/**
 * CSV of the invoices or payments in a period. Columns are customer-facing
 * business data only: no cost or profit, so any team role may export.
 */
export const exportReportCsvService = async ({
  tenantId,
  dataset,
  range,
  scope = null,
}: {
  tenantId: string;
  dataset: CsvDataset;
  range: PaymentRange;
  scope?: StoreScope;
}): Promise<{ csv: string; filename: string }> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const { start, end } = getRangeWindow(range);
  const match = { tenantId: tenantObjectId, createdAt: { $gte: start, $lte: end } };

  if (dataset === "invoices") {
    const invoices = await invoiceModel
      .find({
        ...match,
        status: { $ne: "void" },
        ...scopeStoreFilter(scope),
      })
      .sort({ createdAt: 1, _id: 1 })
      .select(
        "number createdAt status customerSnapshot totalKobo carriedBalanceKobo amountPaidKobo balanceKobo dueDate",
      )
      .lean();
    return {
      filename: `ownashop-invoices-${range}-${new Date().toISOString().slice(0, 10)}.csv`,
      csv: toCsv(
        [
          "Invoice",
          "Issued",
          "Customer",
          "Phone",
          "Status",
          "Total (NGN)",
          "Paid (NGN)",
          "Balance (NGN)",
          "Due date",
          "Previous balance (NGN)",
        ],
        invoices.map((invoice) => [
          invoice.number,
          invoice.createdAt,
          invoice.customerSnapshot?.name,
          invoice.customerSnapshot?.phone,
          invoice.status,
          // A carried previous balance was already billed on older bills.
          naira(invoice.totalKobo - (invoice.carriedBalanceKobo ?? 0)),
          naira(invoice.amountPaidKobo),
          naira(invoice.balanceKobo),
          invoice.dueDate ?? "",
          naira(invoice.carriedBalanceKobo ?? 0),
        ]),
      ),
    };
  }

  const scopeInvoiceIds =
    scope === null
      ? null
      : await invoiceModel.distinct("_id", {
          tenantId: tenantObjectId,
          ...scopeStoreFilter(scope),
        });
  const payments = await paymentModel.aggregate<{
    reference: string;
    provider: string;
    status: string;
    amountKobo: number;
    paidAt?: Date;
    createdAt: Date;
    invoiceNumber?: string;
  }>([
    {
      $match: {
        ...match,
        ...(scopeInvoiceIds !== null && {
          invoiceId: { $in: scopeInvoiceIds },
        }),
      },
    },
    { $sort: { createdAt: 1, _id: 1 } },
    {
      $lookup: {
        from: "invoices",
        localField: "invoiceId",
        foreignField: "_id",
        pipeline: [{ $project: { number: 1 } }],
        as: "invoice",
      },
    },
    {
      $project: {
        _id: 0,
        reference: 1,
        provider: 1,
        status: 1,
        amountKobo: 1,
        paidAt: 1,
        createdAt: 1,
        invoiceNumber: { $first: "$invoice.number" },
      },
    },
  ]);
  return {
    filename: `ownashop-payments-${range}-${new Date().toISOString().slice(0, 10)}.csv`,
    csv: toCsv(
      [
        "Reference",
        "Invoice",
        "Method",
        "Status",
        "Amount (NGN)",
        "Paid at",
        "Recorded at",
      ],
      payments.map((payment) => [
        payment.reference,
        payment.invoiceNumber,
        payment.provider,
        payment.status,
        naira(payment.amountKobo),
        payment.paidAt ?? "",
        payment.createdAt,
      ]),
    ),
  };
};
