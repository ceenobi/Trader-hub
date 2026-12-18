import { Types } from "mongoose";
import productModel from "../models/product.model.js";
import storeModel from "../models/store.model.js";
import { deriveProductSummaries } from "../services/product.service.js";
import type { ProductStockCondition } from "../types/product.js";

const stockRowMatch = (
  storeId: Types.ObjectId,
  condition: ProductStockCondition,
) =>
  condition === "new"
    ? // Rows created before the condition field existed are sellable stock.
      { storeId, $or: [{ condition: "new" }, { condition: { $exists: false } }] }
    : { storeId, condition };

/**
 * Applies a stock delta and reports whether the row actually changed.
 * `$inc` with a non-matching array filter is a successful no-op in MongoDB,
 * so the result must be checked with `modifiedCount` instead of relying on
 * the returned document.
 */
export const applyStockDelta = async (
  tenantId: Types.ObjectId,
  productId: Types.ObjectId,
  variantKey: string | undefined,
  storeId: Types.ObjectId,
  condition: ProductStockCondition,
  delta: number,
): Promise<boolean> => {
  if (delta === 0) return true;

  // Legacy rows have no condition and implicitly hold sellable stock.
  if (condition === "new") {
    if (variantKey) {
      await productModel.updateOne(
        { _id: productId, tenantId },
        {
          $set: {
            "variants.$[variant].stockByLocation.$[stock].condition": "new",
          },
        },
        {
          arrayFilters: [
            { "variant.key": variantKey },
            { "stock.condition": { $exists: false } },
          ],
        },
      );
    } else {
      await productModel.updateOne(
        { _id: productId, tenantId },
        { $set: { "stockByLocation.$[stock].condition": "new" } },
        { arrayFilters: [{ "stock.condition": { $exists: false } }] },
      );
    }
  }

  // Credits may land on a location/condition row that does not exist yet.
  if (delta > 0) {
    const match = stockRowMatch(storeId, condition);
    if (variantKey) {
      await productModel.updateOne(
        {
          _id: productId,
          tenantId,
          variants: {
            $elemMatch: {
              key: variantKey,
              stockByLocation: { $not: { $elemMatch: match } },
            },
          },
        },
        {
          $push: {
            "variants.$[variant].stockByLocation": {
              storeId,
              condition,
              quantity: 0,
            },
          },
        },
        { arrayFilters: [{ "variant.key": variantKey }] },
      );
    } else {
      await productModel.updateOne(
        {
          _id: productId,
          tenantId,
          stockByLocation: { $not: { $elemMatch: match } },
        },
        { $push: { stockByLocation: { storeId, condition, quantity: 0 } } },
      );
    }
  }

  // The quantity guard lives in the document query: Mongoose can drop
  // operator conditions from arrayFilters, and an array filter that matches
  // nothing still counts as an update because Mongoose stamps updatedAt.
  const result = variantKey
    ? await productModel.updateOne(
        {
          _id: productId,
          tenantId,
          ...(delta < 0 && {
            variants: {
              $elemMatch: {
                key: variantKey,
                stockByLocation: {
                  $elemMatch: {
                    storeId,
                    condition,
                    quantity: { $gte: Math.abs(delta) },
                  },
                },
              },
            },
          }),
        },
        {
          $inc: {
            "variants.$[variant].stockByLocation.$[stock].quantity": delta,
          },
        },
        {
          arrayFilters: [
            { "variant.key": variantKey },
            { "stock.storeId": storeId, "stock.condition": condition },
          ],
          timestamps: false,
        },
      )
    : await productModel.updateOne(
        {
          _id: productId,
          tenantId,
          ...(delta < 0 && {
            stockByLocation: {
              $elemMatch: {
                storeId,
                condition,
                quantity: { $gte: Math.abs(delta) },
              },
            },
          }),
        },
        { $inc: { "stockByLocation.$[stock].quantity": delta } },
        {
          arrayFilters: [
            { "stock.storeId": storeId, "stock.condition": condition },
          ],
          timestamps: false,
        },
      );
  return result.modifiedCount > 0;
};

export const refreshProductSummary = async (
  tenantId: Types.ObjectId,
  productId: Types.ObjectId,
) => {
  const product = await productModel.findOne({ _id: productId, tenantId });
  if (!product) return;

  if (product.variants.length === 0) {
    // Legacy product: the product-level rows are the source of truth.
    const rows = (product.stockByLocation ?? []) as Array<{
      quantity: number;
      condition?: ProductStockCondition;
    }>;
    const sum = (condition: ProductStockCondition) =>
      rows
        .filter((row) => (row.condition ?? "new") === condition)
        .reduce((total, row) => total + row.quantity, 0);
    await productModel.updateOne(
      { _id: productId, tenantId },
      {
        $set: {
          quantityInStock: sum("new"),
          damagedQuantity: sum("damaged"),
        },
      },
    );
    return;
  }

  // Variant rows are the source of truth; product-level rows mirror their
  // totals and the first shelf code, exactly like product writes do.
  const stores = await storeModel
    .find({ tenantId })
    .select("_id")
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  const summary = deriveProductSummaries(
    product.variants as unknown as Parameters<
      typeof deriveProductSummaries
    >[0],
    stores.map((store) => store._id),
  );
  await productModel.updateOne(
    { _id: productId, tenantId },
    {
      $set: {
        stockByLocation: summary.stockByLocation,
        quantityInStock: summary.quantityInStock,
        damagedQuantity: summary.damagedQuantity,
      },
    },
  );
};

/**
 * Variant rows hold stock for current products; only legacy products without
 * variants keep stock on the product-level rows. Passing `undefined` to
 * `applyStockDelta` targets the legacy product-level rows.
 */
export const resolveStockVariantKey = (
  product: { variants?: Array<{ key: string }> },
  variantKey?: string,
): string | undefined =>
  variantKey ?? product.variants?.[0]?.key ?? undefined;

type StockRowLike = {
  storeId: Types.ObjectId | string;
  quantity: number;
  condition?: ProductStockCondition;
};

type StockContainer = {
  stockByLocation?: StockRowLike[];
  variants?: Array<{ key: string; stockByLocation?: StockRowLike[] }>;
};

/** Sellable quantity for one product/variant at one location. */
export const readStockQuantity = (
  product: StockContainer,
  storeId: string | Types.ObjectId,
  variantKey: string | undefined,
  condition: ProductStockCondition = "new",
): number => {
  const rows = variantKey
    ? (product.variants?.find((variant) => variant.key === variantKey)
        ?.stockByLocation ?? [])
    : (product.stockByLocation ?? []);
  return rows
    .filter(
      (row) =>
        row.storeId.toString() === storeId.toString() &&
        (row.condition ?? "new") === condition,
    )
    .reduce((total, row) => total + row.quantity, 0);
};
