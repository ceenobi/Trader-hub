import { Types } from "mongoose";
import {
  availableWindowDays,
  estimateVelocity,
  type VelocityEstimate,
} from "../libs/sales-velocity.js";
import invoiceModel from "../models/invoice.model.js";
import {
  DEFAULT_LEAD_TIME_DAYS,
  DEFAULT_LOW_STOCK_THRESHOLD,
} from "../types/store.js";

type StockRow = {
  storeId: Types.ObjectId | string;
  quantity: number;
  condition?: string;
};

/** Sellable (new) units per location, keyed by store id. */
export const newStockByStore = (rows: StockRow[] | undefined): Map<string, number> => {
  const quantities = new Map<string, number>();
  for (const row of rows ?? []) {
    if ((row.condition ?? "new") !== "new") continue;
    const storeId = row.storeId.toString();
    quantities.set(storeId, (quantities.get(storeId) ?? 0) + row.quantity);
  }
  return quantities;
};

/**
 * Units sold per product and location since `since`, from issued (non-void)
 * invoice line items. `productId -> storeId -> units`.
 */
export type SoldIndex = Map<string, Map<string, number>>;

export const getSoldIndex = async ({
  since,
  tenantId,
}: {
  since: Date;
  tenantId?: Types.ObjectId;
}): Promise<SoldIndex> => {
  const rows = await invoiceModel.aggregate<{
    _id: { productId: Types.ObjectId; storeId: Types.ObjectId };
    quantity: number;
  }>([
    {
      $match: {
        status: { $ne: "void" },
        createdAt: { $gte: since },
        ...(tenantId && { tenantId }),
      },
    },
    { $unwind: "$items" },
    {
      $group: {
        _id: { productId: "$items.productId", storeId: "$storeId" },
        quantity: { $sum: "$items.quantity" },
      },
    },
  ]);

  const index: SoldIndex = new Map();
  for (const row of rows) {
    const productId = row._id.productId?.toString();
    const storeId = row._id.storeId?.toString();
    if (!productId || !storeId) continue;
    const byStore = index.get(productId) ?? new Map<string, number>();
    byStore.set(storeId, row.quantity);
    index.set(productId, byStore);
  }
  return index;
};

export type LocationEstimate = {
  storeId: string;
  quantity: number;
  threshold: number;
  leadTimeDays: number;
  estimate: VelocityEstimate;
};

/**
 * One estimate per location that holds stock of `product`, using the
 * location's threshold and lead time. A product's real age caps the window.
 */
export const estimateProductLocations = ({
  product,
  soldIndex,
  thresholds,
  leadTimes,
}: {
  product: {
    _id: Types.ObjectId | string;
    stockByLocation?: StockRow[];
    createdAt?: Date;
  };
  soldIndex: SoldIndex;
  thresholds: Map<string, number>;
  leadTimes: Map<string, number>;
}): LocationEstimate[] => {
  const productId = product._id.toString();
  const historyDays = availableWindowDays(product.createdAt);
  const quantities = newStockByStore(product.stockByLocation);
  const soldByStore = soldIndex.get(productId);

  return Array.from(quantities.entries()).map(([storeId, quantity]) => ({
    storeId,
    quantity,
    threshold: thresholds.get(storeId) ?? DEFAULT_LOW_STOCK_THRESHOLD,
    leadTimeDays: leadTimes.get(storeId) ?? DEFAULT_LEAD_TIME_DAYS,
    estimate: estimateVelocity({
      unitsSold: soldByStore?.get(storeId) ?? 0,
      quantity,
      windowDays: historyDays,
    }),
  }));
};
