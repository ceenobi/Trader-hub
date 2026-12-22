import { Types } from "mongoose";
import productModel, { type IProduct } from "../models/product.model.js";
import StockAdjustment, {
  type StockAdjustmentReason,
} from "../models/stock-adjustment.model.js";
import storeModel from "../models/store.model.js";
import { deriveProductSummaries } from "./product.service.js";
import { bumpListGeneration } from "../libs/cache.js";
import { logLocationActivity } from "./location-activity.service.js";
import {
  isStoreInScope,
  storeAccessDenied,
  type StoreScope,
} from "../libs/store-scope.js";

type ServiceError = { success: false; status: number; message: string };

export type AdjustStockInput = {
  productId: string;
  variantKey?: string;
  newQuantity: number;
  reason: StockAdjustmentReason;
  note?: string;
};

export type StocktakeItem = {
  productId: string;
  variantKey?: string;
  countedQuantity: number;
};

type AdjustStockResult =
  | {
      success: true;
      message: string;
      previousQuantity: number;
      newQuantity: number;
      delta: number;
    }
  | ServiceError;

type StocktakeResult =
  | {
      success: true;
      message: string;
      checked: number;
      changed: number;
    }
  | ServiceError;

const REMOVAL_REASONS: StockAdjustmentReason[] = [
  "damaged",
  "lost",
  "expired",
  "supplier_return",
];

const applyCountedQuantity = (
  product: IProduct,
  storeId: string,
  variantKey: string,
  newQuantity: number,
  reason: StockAdjustmentReason,
): { previousQuantity: number; delta: number } | ServiceError => {
  const variant =
    product.variants.find((item) => item.key === variantKey) ??
    product.variants[0];
  // Legacy products without variants keep their stock rows on the product.
  const rows = variant ? variant.stockByLocation : product.stockByLocation;

  const row = rows.find(
    (stock) =>
      stock.storeId.toString() === storeId &&
      (stock.condition ?? "new") === "new",
  );
  const previousQuantity = row?.quantity ?? 0;
  const delta = newQuantity - previousQuantity;

  if (REMOVAL_REASONS.includes(reason) && delta > 0) {
    return {
      success: false,
      status: 400,
      message: `A ${reason} adjustment can only reduce stock.`,
    };
  }

  if (row) {
    row.quantity = newQuantity;
  } else if (newQuantity > 0) {
    rows.push({
      storeId: new Types.ObjectId(storeId),
      quantity: newQuantity,
      condition: "new",
    });
  }

  // Damaged units are tracked separately so they never count as sellable.
  if (reason === "damaged" && delta < 0) {
    const damaged = rows.find(
      (stock) =>
        stock.storeId.toString() === storeId && stock.condition === "damaged",
    );
    if (damaged) {
      damaged.quantity += -delta;
    } else {
      rows.push({
        storeId: new Types.ObjectId(storeId),
        quantity: -delta,
        condition: "damaged",
      });
    }
  }

  return { previousQuantity, delta };
};

const saveProductWithSummary = async (product: IProduct) => {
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

  const stores = await storeModel
    .find({ tenantId: product.tenantId })
    .select("_id")
    .lean();
  const summary = deriveProductSummaries(
    product.variants as unknown as Parameters<
      typeof deriveProductSummaries
    >[0],
    stores.map((store) => store._id),
  );

  product.stockByLocation = summary.stockByLocation;
  product.quantityInStock = summary.quantityInStock;
  product.damagedQuantity = summary.damagedQuantity;
  product.unitPriceKobo = summary.unitPriceKobo;
  await product.save();
};

const findActiveStore = async (tenantId: string, storeId: string) => {
  if (!Types.ObjectId.isValid(storeId)) return null;
  return storeModel
    .findOne({
      _id: new Types.ObjectId(storeId),
      tenantId: new Types.ObjectId(tenantId),
      archivedAt: { $exists: false },
    })
    .select("_id store.location");
};

const findActiveProduct = async (tenantId: string, productId: string) => {
  if (!Types.ObjectId.isValid(productId)) return null;
  return productModel.findOne({
    _id: new Types.ObjectId(productId),
    tenantId: new Types.ObjectId(tenantId),
    archivedAt: { $exists: false },
  });
};

export const adjustStockService = async (
  tenantId: string,
  userId: string,
  storeId: string,
  input: AdjustStockInput,
  scope: StoreScope = null,
): Promise<AdjustStockResult> => {
  if (!isStoreInScope(scope, storeId)) return storeAccessDenied();
  const store = await findActiveStore(tenantId, storeId);
  if (!store) {
    return { success: false, status: 404, message: "Location not found." };
  }

  const product = await findActiveProduct(tenantId, input.productId);
  if (!product) {
    return { success: false, status: 404, message: "Product not found." };
  }

  const variantKey = input.variantKey ?? product.variants[0]?.key ?? "default";
  const applied = applyCountedQuantity(
    product,
    storeId,
    variantKey,
    input.newQuantity,
    input.reason,
  );
  if ("success" in applied) return applied;

  await saveProductWithSummary(product);
  await StockAdjustment.create({
    tenantId: new Types.ObjectId(tenantId),
    storeId: new Types.ObjectId(storeId),
    productId: product._id,
    ...(variantKey !== "default" && { variantKey }),
    reason: input.reason,
    previousQuantity: applied.previousQuantity,
    newQuantity: input.newQuantity,
    delta: applied.delta,
    ...(input.note && { note: input.note }),
    adjustedBy: new Types.ObjectId(userId),
  });
  await logLocationActivity({
    tenantId,
    storeId,
    actorId: userId,
    type: "adjustment",
    message: `${product.name}${variantKey === "default" ? "" : ` (${variantKey})`}: ${applied.previousQuantity} → ${input.newQuantity} (${input.reason})`,
    metadata: {
      productId: product._id.toString(),
      reason: input.reason,
      delta: applied.delta,
    },
  });

  await bumpListGeneration("products");

  return {
    success: true,
    message: "Stock updated.",
    previousQuantity: applied.previousQuantity,
    newQuantity: input.newQuantity,
    delta: applied.delta,
  };
};

export const stocktakeService = async (
  tenantId: string,
  userId: string,
  storeId: string,
  items: StocktakeItem[],
  scope: StoreScope = null,
): Promise<StocktakeResult> => {
  if (!isStoreInScope(scope, storeId)) return storeAccessDenied();
  const store = await findActiveStore(tenantId, storeId);
  if (!store) {
    return { success: false, status: 404, message: "Location not found." };
  }

  const productIds = [...new Set(items.map((item) => item.productId))];
  const products = await productModel.find({
    _id: { $in: productIds.map((id) => new Types.ObjectId(id)) },
    tenantId: new Types.ObjectId(tenantId),
    archivedAt: { $exists: false },
  });
  const byId = new Map(
    products.map((product) => [product._id.toString(), product]),
  );

  const records: Array<Record<string, unknown>> = [];
  const touched = new Set<string>();
  let checked = 0;

  for (const item of items) {
    const product = byId.get(item.productId);
    if (!product) continue;

    const variantKey = item.variantKey ?? product.variants[0]?.key ?? "default";
    const applied = applyCountedQuantity(
      product,
      storeId,
      variantKey,
      item.countedQuantity,
      "stocktake",
    );
    if ("success" in applied) continue;

    checked++;
    touched.add(product._id.toString());
    if (applied.delta === 0) continue;

    records.push({
      tenantId: new Types.ObjectId(tenantId),
      storeId: new Types.ObjectId(storeId),
      productId: product._id,
      ...(variantKey !== "default" && { variantKey }),
      reason: "stocktake",
      previousQuantity: applied.previousQuantity,
      newQuantity: item.countedQuantity,
      delta: applied.delta,
      adjustedBy: new Types.ObjectId(userId),
    });
  }

  for (const productId of touched) {
    const product = byId.get(productId);
    if (product) await saveProductWithSummary(product);
  }

  if (records.length > 0) {
    await StockAdjustment.insertMany(records);
  }
  await logLocationActivity({
    tenantId,
    storeId,
    actorId: userId,
    type: "stocktake",
    message: `Stock count at ${store.store.location}: ${checked} checked, ${records.length} changed`,
  });

  await bumpListGeneration("products");

  return {
    success: true,
    message: `Stock count saved. ${records.length} of ${checked} counts changed.`,
    checked,
    changed: records.length,
  };
};
