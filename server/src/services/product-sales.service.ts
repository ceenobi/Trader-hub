import { Types } from "mongoose";
import {
  availableWindowDays,
  estimateVelocity,
  VELOCITY_WINDOW_DAYS,
  type VelocityEstimate,
} from "../libs/sales-velocity.js";
import invoiceModel from "../models/invoice.model.js";
import productModel from "../models/product.model.js";
import {
  isStoreInScope,
  scopeStoreFilter,
  type StoreScope,
} from "../libs/store-scope.js";

const WINDOW_DAYS = VELOCITY_WINDOW_DAYS;

type ServiceError = { success: false; status: number; message: string };

/**
 * Sales history for one product, built from invoice line items. Voided
 * invoices are excluded. Days are bucketed in UTC so the labels match
 * MongoDB's $dateToString output.
 */
export const getProductSalesService = async (
  tenantId: string,
  productId: string,
  scope: StoreScope = null,
): Promise<
  | {
      success: true;
      sales: {
        product: { _id: string; name: string };
        windowDays: number;
        daily: Array<{ date: string; quantity: number; revenueKobo: number }>;
        totals: {
          quantity: number;
          revenueKobo: number;
          lastSoldAt: Date | null;
        };
        recent: Array<{
          invoiceId: string;
          number: string;
          customerName: string;
          createdAt: Date;
          quantity: number;
          lineTotalKobo: number;
        }>;
        velocity: VelocityEstimate & {
          totalQuantity: number;
          byStore: Array<
            VelocityEstimate & { storeId: string; quantity: number }
          >;
        };
      };
    }
  | ServiceError
> => {
  if (!Types.ObjectId.isValid(productId)) {
    return { success: false, status: 400, message: "Invalid product." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const productObjectId = new Types.ObjectId(productId);
  const product = await productModel
    .findOne({ _id: productObjectId, tenantId: tenantObjectId })
    .select("_id name stockByLocation createdAt")
    .lean();
  if (!product) {
    return { success: false, status: 404, message: "Product not found." };
  }

  const since = new Date();
  since.setUTCDate(since.getUTCDate() - (WINDOW_DAYS - 1));
  since.setUTCHours(0, 0, 0, 0);

  const baseMatch = {
    tenantId: tenantObjectId,
    status: { $ne: "void" },
    "items.productId": productObjectId,
    ...scopeStoreFilter(scope),
  };

  const [dailyRows, totalsRows, recent, soldByStoreRows] = await Promise.all([
    invoiceModel.aggregate<{
      _id: string;
      quantity: number;
      revenueKobo: number;
    }>([
      { $match: { ...baseMatch, createdAt: { $gte: since } } },
      { $unwind: "$items" },
      { $match: { "items.productId": productObjectId } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          quantity: { $sum: "$items.quantity" },
          revenueKobo: { $sum: "$items.lineTotalKobo" },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    invoiceModel.aggregate<{
      quantity: number;
      revenueKobo: number;
      lastSoldAt: Date;
    }>([
      { $match: baseMatch },
      { $unwind: "$items" },
      { $match: { "items.productId": productObjectId } },
      {
        $group: {
          _id: null,
          quantity: { $sum: "$items.quantity" },
          revenueKobo: { $sum: "$items.lineTotalKobo" },
          lastSoldAt: { $max: "$createdAt" },
        },
      },
    ]),
    invoiceModel.aggregate<{
      invoiceId: Types.ObjectId;
      number: string;
      customerName: string;
      createdAt: Date;
      quantity: number;
      lineTotalKobo: number;
    }>([
      { $match: baseMatch },
      { $unwind: "$items" },
      { $match: { "items.productId": productObjectId } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $limit: 5 },
      {
        $project: {
          _id: 0,
          invoiceId: "$_id",
          number: "$number",
          customerName: "$customerSnapshot.name",
          createdAt: "$createdAt",
          quantity: "$items.quantity",
          lineTotalKobo: "$items.lineTotalKobo",
        },
      },
    ]),
    // Units sold per selling location inside the same window, so a run-out
    // estimate can be made for each shop instead of the business as a whole.
    invoiceModel.aggregate<{ _id: Types.ObjectId; quantity: number }>([
      { $match: { ...baseMatch, createdAt: { $gte: since } } },
      { $unwind: "$items" },
      { $match: { "items.productId": productObjectId } },
      { $group: { _id: "$storeId", quantity: { $sum: "$items.quantity" } } },
    ]),
  ]);

  const byDate = new Map(dailyRows.map((row) => [row._id, row]));
  const daily = Array.from({ length: WINDOW_DAYS }, (_, index) => {
    const date = new Date(since);
    date.setUTCDate(since.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    const row = byDate.get(key);
    return {
      date: key,
      quantity: row?.quantity ?? 0,
      revenueKobo: row?.revenueKobo ?? 0,
    };
  });

  const totals = totalsRows[0];

  const historyDays = availableWindowDays(product.createdAt);
  const soldByStore = new Map(
    soldByStoreRows.map((row) => [row._id?.toString() ?? "", row.quantity]),
  );
  const quantityByStore = new Map<string, number>();
  for (const row of product.stockByLocation ?? []) {
    if ((row.condition ?? "new") !== "new") continue;
    const storeId = row.storeId.toString();
    if (!isStoreInScope(scope, storeId)) continue;
    quantityByStore.set(storeId, (quantityByStore.get(storeId) ?? 0) + row.quantity);
  }
  const totalQuantity = Array.from(quantityByStore.values()).reduce(
    (total, quantity) => total + quantity,
    0,
  );
  const unitsSoldInWindow = Array.from(soldByStore.values()).reduce(
    (total, quantity) => total + quantity,
    0,
  );

  const velocity = {
    ...estimateVelocity({
      unitsSold: unitsSoldInWindow,
      quantity: totalQuantity,
      windowDays: historyDays,
    }),
    totalQuantity,
    byStore: Array.from(
      new Set([...quantityByStore.keys(), ...soldByStore.keys()]),
    )
      .filter(Boolean)
      .map((storeId) => {
        const quantity = quantityByStore.get(storeId) ?? 0;
        return {
          storeId,
          quantity,
          ...estimateVelocity({
            unitsSold: soldByStore.get(storeId) ?? 0,
            quantity,
            windowDays: historyDays,
          }),
        };
      }),
  };

  return {
    success: true,
    sales: {
      product: { _id: product._id.toString(), name: product.name },
      windowDays: WINDOW_DAYS,
      daily,
      totals: {
        quantity: totals?.quantity ?? 0,
        revenueKobo: totals?.revenueKobo ?? 0,
        lastSoldAt: totals?.lastSoldAt ?? null,
      },
      velocity,
      recent: recent.map((row) => ({
        invoiceId: row.invoiceId.toString(),
        number: row.number,
        customerName: row.customerName,
        createdAt: row.createdAt,
        quantity: row.quantity,
        lineTotalKobo: row.lineTotalKobo,
      })),
    },
  };
};
