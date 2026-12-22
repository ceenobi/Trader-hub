import { Types } from "mongoose";
import {
  availableWindowDays,
  estimateVelocity,
  isStockAtRisk,
  VELOCITY_WINDOW_DAYS,
  velocityWindowStart,
  type VelocityBasis,
} from "../libs/sales-velocity.js";
import { lagosDateKey, LAGOS_TIMEZONE } from "../libs/payment-metrics.js";
import invoiceModel from "../models/invoice.model.js";
import productModel from "../models/product.model.js";
import storeModel from "../models/store.model.js";
import {
  DEFAULT_LEAD_TIME_DAYS,
  DEFAULT_LOW_STOCK_THRESHOLD,
} from "../types/store.js";
import { newStockByStore } from "./sales-velocity.service.js";
import {
  isStoreInScope,
  storeAccessDenied,
  type StoreScope,
} from "../libs/store-scope.js";

const DAY_MS = 86_400_000;

type ServiceError = { success: false; status: number; message: string };

export type LocationPerformanceProduct = {
  productId: string;
  name: string;
  sellingUnit: string;
  unitsSold: number;
  revenueKobo: number;
  quantity: number;
  perDay: number;
  daysOfStockLeft: number | null;
  basis: VelocityBasis;
};

export type LocationPerformance = {
  store: { _id: string; name: string };
  windowDays: number;
  totals: { unitsSold: number; revenueKobo: number; invoiceCount: number };
  previous: { unitsSold: number; revenueKobo: number; invoiceCount: number };
  daily: Array<{ date: string; unitsSold: number; revenueKobo: number }>;
  atRiskCount: number;
  products: LocationPerformanceProduct[];
};

/**
 * Sales performance for one location over the same 30-day window the
 * dashboard uses, plus how its stock is holding up against that demand.
 */
export const getLocationPerformanceService = async (
  tenantId: string,
  storeId: string,
  scope: StoreScope = null,
): Promise<{ success: true; performance: LocationPerformance } | ServiceError> => {
  if (!Types.ObjectId.isValid(storeId)) {
    return { success: false, status: 400, message: "Invalid location." };
  }

  if (!isStoreInScope(scope, storeId)) {
    return storeAccessDenied();
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const storeObjectId = new Types.ObjectId(storeId);
  const store = await storeModel
    .findOne({ _id: storeObjectId, tenantId: tenantObjectId })
    .select("_id store.location lowStockThreshold leadTimeDays")
    .lean();
  if (!store) {
    return { success: false, status: 404, message: "Location not found." };
  }

  const since = velocityWindowStart();
  const previousSince = new Date(
    since.getTime() - VELOCITY_WINDOW_DAYS * DAY_MS,
  );
  const invoiceScope = {
    tenantId: tenantObjectId,
    storeId: storeObjectId,
    status: { $ne: "void" },
  };

  const [byProductRows, dailyRows, invoiceCount, previousInvoiceCount, products] =
    await Promise.all([
      invoiceModel.aggregate<{
        _id: { productId: Types.ObjectId; current: boolean };
        unitsSold: number;
        revenueKobo: number;
      }>([
        { $match: { ...invoiceScope, createdAt: { $gte: previousSince } } },
        { $unwind: "$items" },
        {
          $group: {
            _id: {
              productId: "$items.productId",
              current: { $gte: ["$createdAt", since] },
            },
            unitsSold: { $sum: "$items.quantity" },
            revenueKobo: { $sum: "$items.lineTotalKobo" },
          },
        },
      ]),
      invoiceModel.aggregate<{
        _id: string;
        unitsSold: number;
        revenueKobo: number;
      }>([
        { $match: { ...invoiceScope, createdAt: { $gte: since } } },
        { $unwind: "$items" },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$createdAt",
                timezone: LAGOS_TIMEZONE,
              },
            },
            unitsSold: { $sum: "$items.quantity" },
            revenueKobo: { $sum: "$items.lineTotalKobo" },
          },
        },
      ]),
      invoiceModel.countDocuments({ ...invoiceScope, createdAt: { $gte: since } }),
      invoiceModel.countDocuments({
        ...invoiceScope,
        createdAt: { $gte: previousSince, $lt: since },
      }),
      productModel
        .find({
          tenantId: tenantObjectId,
          "stockByLocation.storeId": storeObjectId,
          archivedAt: { $exists: false },
        })
        .select("_id name sellingUnit stockByLocation reorderPoints createdAt")
        .lean(),
    ]);

  const current = new Map<string, { unitsSold: number; revenueKobo: number }>();
  const previous = new Map<string, { unitsSold: number; revenueKobo: number }>();
  for (const row of byProductRows) {
    const productId = row._id.productId?.toString();
    if (!productId) continue;
    const target = row._id.current ? current : previous;
    target.set(productId, {
      unitsSold: row.unitsSold,
      revenueKobo: row.revenueKobo,
    });
  }

  const dailyByDate = new Map(dailyRows.map((row) => [row._id, row]));
  const daily = Array.from({ length: VELOCITY_WINDOW_DAYS }, (_, index) => {
    const date = lagosDateKey(new Date(since.getTime() + index * DAY_MS));
    const row = dailyByDate.get(date);
    return {
      date,
      unitsSold: row?.unitsSold ?? 0,
      revenueKobo: row?.revenueKobo ?? 0,
    };
  });

  const storeThreshold = store.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD;
  const leadTimeDays = store.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS;

  let atRiskCount = 0;
  const productRows: LocationPerformanceProduct[] = [];
  for (const product of products) {
    const productId = product._id.toString();
    const quantity = newStockByStore(product.stockByLocation).get(storeId) ?? 0;
    const sold = current.get(productId);
    const unitsSold = sold?.unitsSold ?? 0;
    const revenueKobo = sold?.revenueKobo ?? 0;
    const estimate = estimateVelocity({
      unitsSold,
      quantity,
      windowDays: availableWindowDays(product.createdAt),
    });
    const reorderPoint = (
      product as unknown as {
        reorderPoints?: Array<{ storeId: { toString(): string }; value: number }>;
      }
    ).reorderPoints?.find((point) => point.storeId.toString() === storeId)?.value;

    if (
      isStockAtRisk({
        quantity,
        threshold: reorderPoint ?? storeThreshold,
        leadTimeDays,
        estimate,
      })
    ) {
      atRiskCount++;
    }

    productRows.push({
      productId,
      name: product.name,
      sellingUnit: product.sellingUnit,
      unitsSold,
      revenueKobo,
      quantity,
      perDay: estimate.perDay,
      daysOfStockLeft: estimate.daysOfStockLeft,
      basis: estimate.basis,
    });
  }
  productRows.sort(
    (a, b) => b.unitsSold - a.unitsSold || a.name.localeCompare(b.name),
  );

  const totals = Array.from(current.values()).reduce(
    (sum, row) => ({
      unitsSold: sum.unitsSold + row.unitsSold,
      revenueKobo: sum.revenueKobo + row.revenueKobo,
    }),
    { unitsSold: 0, revenueKobo: 0 },
  );
  const previousTotals = Array.from(previous.values()).reduce(
    (sum, row) => ({
      unitsSold: sum.unitsSold + row.unitsSold,
      revenueKobo: sum.revenueKobo + row.revenueKobo,
    }),
    { unitsSold: 0, revenueKobo: 0 },
  );

  return {
    success: true,
    performance: {
      store: { _id: storeId, name: store.store.location },
      windowDays: VELOCITY_WINDOW_DAYS,
      totals: { ...totals, invoiceCount },
      previous: { ...previousTotals, invoiceCount: previousInvoiceCount },
      daily,
      atRiskCount,
      products: productRows,
    },
  };
};
