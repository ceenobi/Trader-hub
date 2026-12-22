import { Types, type QueryFilter, type UpdateQuery } from "mongoose";
import type { z } from "zod";
import logger from "../config/logger.js";
import { bumpListGeneration } from "../libs/cache.js";
import { deleteFromCloudinary } from "../config/upload.js";
import type {
  createProductSchema,
  listProductsQuerySchema,
  updateProductSchema,
} from "../libs/validations.js";
import productModel, {
  type IProduct,
  type ProductImage,
  type ProductPriceBreak,
  type ProductPrices,
  type ProductVariant,
  type ProductVariantAxis,
} from "../models/product.model.js";
import storeModel from "../models/store.model.js";
import {
  MAX_PRODUCT_VARIANTS,
  PRODUCT_CURRENCY,
  PRODUCT_STOCK_CONDITIONS,
  LEGACY_PRODUCT_UPLOAD_FOLDER,
  PRODUCT_UPLOAD_FOLDER,
  type ProductCurrency,
  type ProductStockCondition,
  type ProductSellingUnit,
  type ProductSortField,
} from "../types/product.js";
import { DEFAULT_LOW_STOCK_THRESHOLD } from "../types/store.js";
import { recordAudit } from "./audit.service.js";
import { refreshCatalogueIndex } from "./catalogue-index.service.js";
import {
  STORE_ACCESS_DENIED_MESSAGE,
  isStoreInScope,
  storeAccessDenied,
  type StoreScope,
} from "../libs/store-scope.js";

type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
type ProductPriceInput = NonNullable<CreateProductInput["prices"]>;
type ProductStockInput = NonNullable<CreateProductInput["stockByLocation"]>;

type CreateProductResult =
  | { success: true; product: IProduct }
  | { success: false; status: number; message: string };

export type UpdateProductResult =
  | { success: true; product: IProduct }
  | { success: false; status: number; message: string };

export type ArchiveProductResult =
  | { success: true; archived: boolean }
  | { success: false; status: number; message: string };

export type RestoreProductResult =
  | { success: true; product: IProduct }
  | { success: false; status: number; message: string };

export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
export type ProductStockStatus = "out" | "low" | "healthy";

export type ListedProductStock = {
  storeId: string;
  quantity: number;
  damagedQuantity: number;
  reorderPoint?: number;
  status: ProductStockStatus;
  binLocation?: string;
};

export type ListedProductVariant = {
  key: string;
  options: Record<string, string>;
  sku?: string;
  prices: ProductPrices;
  priceBreaks: ProductPriceBreak[];
  stockByLocation: ListedProductStock[];
  stockStatus: ProductStockStatus;
  images: ProductImage[];
  /** Effective cost: the variant override, else the product's cost. */
  costPriceKobo?: number;
};

export type ListedProduct = {
  _id: string;
  name: string;
  category: string;
  sellingUnit: ProductSellingUnit;
  prices: ProductPrices;
  priceBreaks: ProductPriceBreak[];
  stockByLocation: ListedProductStock[];
  stockStatus: ProductStockStatus;
  unitPriceKobo: number;
  currency: ProductCurrency;
  quantityInStock: number;
  damagedQuantity: number;
  storeId: string;
  images: ProductImage[];
  variantAxes: ProductVariantAxis[];
  variants: ListedProductVariant[];
  hasVariants: boolean;
  reorderPoints: Array<{ storeId: string; value: number }>;
  /** Omitted for roles that may not see cost prices. */
  costPriceKobo?: number;
  archivedAt?: Date;
  createdAt: Date;
};

export type ProductDetail = ListedProduct & {
  updatedAt: Date;
};

export type GetProductResult =
  | { success: true; product: ProductDetail }
  | { success: false; status: number; message: string };

export type ProductListSummary = {
  totalProducts: number;
  outOfStock: number;
  lowStock: number;
  healthyStock: number;
  totalUnits: number;
};

export type ProductListResult = {
  items: ListedProduct[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
  summary: ProductListSummary;
};

type ProductFilter = QueryFilter<IProduct>;

type LeanProduct = {
  _id: Types.ObjectId;
  name: string;
  category: string;
  sellingUnit: ProductSellingUnit;
  prices: ProductPrices;
  priceBreaks: ProductPriceBreak[];
  stockByLocation: Array<{
    storeId: Types.ObjectId;
    quantity: number;
    condition?: ProductStockCondition;
    binLocation?: string;
  }>;
  reorderPoints?: Array<{ storeId: Types.ObjectId; value: number }>;
  costPriceKobo?: number;
  unitPriceKobo: number;
  damagedQuantity: number;
  currency: ProductCurrency;
  quantityInStock: number;
  storeId: Types.ObjectId;
  images: ProductImage[];
  variantAxes: ProductVariantAxis[];
  variants: ProductVariant[];
  archivedAt?: Date;
  createdAt: Date;
};

const PRODUCT_LIST_FIELDS =
  "_id name category sellingUnit prices priceBreaks stockByLocation reorderPoints costPriceKobo " +
  "unitPriceKobo damagedQuantity currency quantityInStock storeId images variantAxes variants archivedAt createdAt";

const PRODUCT_DETAIL_FIELDS = `${PRODUCT_LIST_FIELDS} updatedAt`;

const SORT_FIELD_MAP: Record<ProductSortField, string> = {
  createdAt: "createdAt",
  name: "name",
  price: "prices.retailPriceKobo",
  stock: "quantityInStock",
};

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getVariantKey = (
  options: Record<string, string>,
  axes: ProductVariantAxis[],
): string => {
  if (axes.length > 0) {
    return axes.map((axis) => `${axis.name}:${options[axis.name]}`).join("|");
  }
  const entries = Object.entries(options).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return entries.length > 0
    ? entries.map(([name, value]) => `${name}:${value}`).join("|")
    : "default";
};

export const buildVariantCombinations = (axes: ProductVariantAxis[]) => {
  let combinations: Array<Record<string, string>> = [{}];
  for (const axis of axes) {
    combinations = combinations.flatMap((combination) =>
      axis.values.map((value) => ({ ...combination, [axis.name]: value })),
    );
  }
  return combinations.map((options) => ({
    key: getVariantKey(options, axes),
    options,
  }));
};

const buildOrderedStock = (
  input: ProductStockInput,
  storeIds: Types.ObjectId[],
) => {
  const submitted = new Map(
    input.map((stock) => [
      `${stock.storeId.toLowerCase()}:${stock.condition ?? "new"}`,
      {
        quantity: stock.quantity,
        binLocation: stock.binLocation?.trim() || undefined,
      },
    ]),
  );
  return storeIds.flatMap((storeId) =>
    PRODUCT_STOCK_CONDITIONS.map((condition) => {
      const entry = submitted.get(
        `${storeId.toString().toLowerCase()}:${condition}`,
      );
      return {
        storeId,
        condition,
        quantity: entry?.quantity ?? 0,
        ...(entry?.binLocation && { binLocation: entry.binLocation }),
      };
    }),
  );
};

export const deriveProductSummaries = (
  variants: ProductVariant[],
  storeIds: Types.ObjectId[],
) => {
  const first = variants[0];
  const stockByLocation = storeIds.flatMap((storeId) =>
    PRODUCT_STOCK_CONDITIONS.map((condition) => {
      const matching = variants
        .map((variant) =>
          variant.stockByLocation.find(
            (entry) =>
              entry.storeId.toString() === storeId.toString() &&
              (entry.condition ?? "new") === condition,
          ),
        )
        .filter((stock) => stock !== undefined);
      const quantity = matching.reduce(
        (total, stock) => total + stock.quantity,
        0,
      );
      // Product-level rows mirror the first variant's shelf code, if any.
      const binLocation = matching.find(
        (stock) => stock.binLocation?.trim(),
      )?.binLocation;
      return {
        storeId,
        condition,
        quantity,
        ...(binLocation && { binLocation }),
      };
    }),
  );
  const quantityInStock = stockByLocation
    .filter((stock) => stock.condition === "new")
    .reduce((total, stock) => total + stock.quantity, 0);
  const damagedQuantity = stockByLocation
    .filter((stock) => stock.condition === "damaged")
    .reduce((total, stock) => total + stock.quantity, 0);

  return {
    prices: first.prices,
    priceBreaks: first.priceBreaks ?? [],
    images: first.images ?? [],
    unitPriceKobo: first.prices.retailPriceKobo,
    stockByLocation,
    quantityInStock,
    damagedQuantity,
  };
};

export const isProductImageOwnedByTenant = (
  publicId: string,
  tenantId: string,
): boolean =>
  publicId.startsWith(`${PRODUCT_UPLOAD_FOLDER}/${tenantId}/`) ||
  publicId.startsWith(`${LEGACY_PRODUCT_UPLOAD_FOLDER}/${tenantId}/`);

const validateProductImageSet = (
  images: ProductImage[],
  tenantId: string,
): string | null => {
  if (images.some((image) => !isProductImageOwnedByTenant(image.publicId, tenantId))) {
    return "Invalid product image.";
  }
  const publicIds = images.map((image) => image.publicId);
  if (new Set(publicIds).size !== publicIds.length) {
    return "Product images must be unique.";
  }
  const positions = images.map((image) => image.position).sort((a, b) => a - b);
  if (positions.some((position, index) => position !== index)) {
    return "Product images must be in order.";
  }
  return null;
};

/** A location with zero units is out of stock; at or below the store's
 * threshold is low; anything above is healthy. */
export const getLocationStockStatus = (
  quantity: number,
  threshold: number,
): ProductStockStatus =>
  quantity <= 0 ? "out" : quantity <= threshold ? "low" : "healthy";

/** A product is out only when every location is out. Any location that is low
 * or out still needs attention, so the product rolls up as low; otherwise it
 * is healthy. */
export const rollupStockStatus = (
  statuses: ProductStockStatus[],
): ProductStockStatus => {
  if (statuses.length === 0 || statuses.every((status) => status === "out")) {
    return "out";
  }
  if (statuses.some((status) => status !== "healthy")) return "low";
  return "healthy";
};

export const getPaginationMeta = (page: number, limit: number, total: number) => {
  const totalPages = Math.ceil(total / limit);
  return {
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1 && total > 0,
  };
};

export const buildProductFilter = (
  query: ListProductsQuery,
  tenantId: Types.ObjectId,
): ProductFilter => {
  const conditions: ProductFilter[] = [
    { tenantId },
    { archivedAt: { $exists: query.archived } },
  ];

  if (query.search) {
    const pattern = escapeRegex(query.search);
    conditions.push({
      $or: [
        { name: { $regex: pattern, $options: "i" } },
        { category: { $regex: pattern, $options: "i" } },
      ],
    });
  }
  if (query.category) conditions.push({ category: query.category });
  if (query.sellingUnit) conditions.push({ sellingUnit: query.sellingUnit });
  if (query.storeId) {
    conditions.push({
      "stockByLocation.storeId": new Types.ObjectId(query.storeId),
    });
  }
  if (query.minPriceKobo !== undefined || query.maxPriceKobo !== undefined) {
    const price: Record<string, number> = {};
    if (query.minPriceKobo !== undefined) price.$gte = query.minPriceKobo;
    if (query.maxPriceKobo !== undefined) price.$lte = query.maxPriceKobo;
    conditions.push({ "prices.retailPriceKobo": price });
  }

  return { $and: conditions };
};

const buildProductSort = (query: ListProductsQuery): Record<string, 1 | -1> => {
  const direction = query.order === "asc" ? 1 : -1;
  return { [SORT_FIELD_MAP[query.sort]]: direction, _id: direction };
};

const toListedStock = (
  stockByLocation: Array<{
    storeId: Types.ObjectId;
    quantity: number;
    condition?: string;
    binLocation?: string;
  }>,
  thresholds: Map<string, number>,
  reorderPoints: Map<string, number>,
  scope: StoreScope = null,
): ListedProductStock[] => {
  const grouped = new Map<
    string,
    {
      storeId: Types.ObjectId;
      quantity: number;
      damagedQuantity: number;
      binLocation?: string;
    }
  >();
  for (const stock of stockByLocation) {
    const storeId = stock.storeId.toString();
    if (!isStoreInScope(scope, storeId)) continue;
    const entry = grouped.get(storeId) ?? {
      storeId: stock.storeId,
      quantity: 0,
      damagedQuantity: 0,
    };
    if ((stock.condition ?? "new") === "damaged") {
      entry.damagedQuantity += stock.quantity;
      if (!entry.binLocation && stock.binLocation?.trim()) {
        entry.binLocation = stock.binLocation.trim();
      }
    } else {
      entry.quantity += stock.quantity;
      if (stock.binLocation?.trim()) {
        entry.binLocation = stock.binLocation.trim();
      }
    }
    grouped.set(storeId, entry);
  }

  return [...grouped.values()].map((stock) => {
    const storeId = stock.storeId.toString();
    // A per-product reorder point overrides the store-wide threshold.
    const reorderPoint = reorderPoints.get(storeId);
    const threshold =
      reorderPoint ??
      thresholds.get(storeId) ??
      DEFAULT_LOW_STOCK_THRESHOLD;
    return {
      storeId,
      quantity: stock.quantity,
      damagedQuantity: stock.damagedQuantity,
      ...(reorderPoint !== undefined && { reorderPoint }),
      ...(stock.binLocation && { binLocation: stock.binLocation }),
      status: getLocationStockStatus(stock.quantity, threshold),
    };
  });
};

const toListItem = (
  product: LeanProduct,
  thresholds: Map<string, number>,
  canSeeCost = true,
  scope: StoreScope = null,
): ListedProduct => {
  const reorderPoints = new Map(
    (product.reorderPoints ?? []).map((point) => [
      point.storeId.toString(),
      point.value,
    ]),
  );
  const stockByLocation = toListedStock(
    product.stockByLocation ?? [],
    thresholds,
    reorderPoints,
    scope,
  );
  const stockStatus = rollupStockStatus(
    stockByLocation.map((stock) => stock.status),
  );
  const quantityInStock = stockByLocation.reduce(
    (total, stock) => total + stock.quantity,
    0,
  );
  const damagedQuantity = stockByLocation.reduce(
    (total, stock) => total + stock.damagedQuantity,
    0,
  );
  const primaryStoreId =
    scope === null || isStoreInScope(scope, product.storeId.toString())
      ? product.storeId.toString()
      : (stockByLocation[0]?.storeId ?? "");

  const variants: ListedProductVariant[] = (product.variants ?? []).map(
    (variant) => {
      const variantStock = toListedStock(
        variant.stockByLocation ?? [],
        thresholds,
        reorderPoints,
        scope,
      );
      return {
        key: variant.key,
        options: variant.options ?? {},
        ...(variant.sku && { sku: variant.sku }),
        prices: variant.prices,
        priceBreaks: variant.priceBreaks ?? [],
        stockByLocation: variantStock,
        stockStatus: rollupStockStatus(
          variantStock.map((stock) => stock.status),
        ),
        images: variant.images ?? [],
        ...(canSeeCost && {
          costPriceKobo: variant.costPriceKobo ?? product.costPriceKobo,
        }),
      };
    },
  );

  if (variants.length === 0) {
    // Existing variant-less products are exposed as one implicit Default variant.
    variants.push({
      key: "default",
      options: {},
      prices: product.prices,
      priceBreaks: product.priceBreaks ?? [],
      stockByLocation,
      stockStatus,
      images: product.images ?? [],
      ...(canSeeCost && { costPriceKobo: product.costPriceKobo }),
    });
  }

  return {
    _id: product._id.toString(),
    name: product.name,
    category: product.category,
    sellingUnit: product.sellingUnit,
    prices: product.prices,
    priceBreaks: product.priceBreaks ?? [],
    stockByLocation,
    stockStatus,
    unitPriceKobo: product.unitPriceKobo,
    currency: product.currency,
    quantityInStock,
    damagedQuantity,
    storeId: primaryStoreId,
    images: product.images ?? [],
    variantAxes: product.variantAxes ?? [],
    variants,
    hasVariants: (product.variants ?? []).length > 0,
    reorderPoints: (product.reorderPoints ?? [])
      .filter((point) => isStoreInScope(scope, point.storeId.toString()))
      .map((point) => ({
        storeId: point.storeId.toString(),
        value: point.value,
      })),
    ...(canSeeCost &&
      product.costPriceKobo !== undefined && {
        costPriceKobo: product.costPriceKobo,
      }),
    ...(product.archivedAt && { archivedAt: product.archivedAt }),
    createdAt: product.createdAt,
  };
};

export const resolveProductPrices = (prices: ProductPriceInput) => ({
  retailPriceKobo: prices.retailPriceKobo,
  semiWholesalePriceKobo:
    prices.semiWholesalePriceKobo ?? prices.retailPriceKobo,
  bulkImporterPriceKobo:
    prices.bulkImporterPriceKobo ?? prices.retailPriceKobo,
});

export const hasCompleteTenantStock = (
  tenantStoreIds: string[],
  stockByLocation: ProductStockInput,
): boolean => {
  const submittedKeys = stockByLocation.map(
    (stock) =>
      `${stock.storeId.toLowerCase()}:${stock.condition ?? "new"}`,
  );
  const submittedStoreIds = new Set(
    stockByLocation.map((stock) => stock.storeId.toLowerCase()),
  );

  return (
    tenantStoreIds.length > 0 &&
    new Set(submittedKeys).size === submittedKeys.length &&
    tenantStoreIds.every((storeId) =>
      submittedStoreIds.has(storeId.toLowerCase()),
    )
  );
};

type NormalizeVariantsResult =
  | {
      success: true;
      variants: ProductVariant[];
      variantAxes: ProductVariantAxis[];
    }
  | { success: false; status: number; message: string };

const normalizeProductVariants = (
  input: CreateProductInput | UpdateProductInput,
  storeIds: Types.ObjectId[],
  validationStoreIds: Types.ObjectId[] = storeIds,
  allowedStoreIds?: Set<string>,
): NormalizeVariantsResult => {
  const variantAxes = input.variantAxes ?? [];
  const variantInputs = input.variants ?? [];

  if (variantInputs.length === 0) {
    if (!input.prices || !input.stockByLocation) {
      return {
        success: false,
        status: 400,
        message: "Add prices and opening stock, or define variants.",
      };
    }
    if (
      allowedStoreIds &&
      input.stockByLocation.some(
        (stock) => !allowedStoreIds.has(stock.storeId.toLowerCase()),
      )
    ) {
      return {
        success: false,
        status: 403,
        message: STORE_ACCESS_DENIED_MESSAGE,
      };
    }
    return {
      success: true,
      variantAxes,
      variants: [
        {
          key: "default",
          options: {},
          prices: resolveProductPrices(input.prices),
          priceBreaks: input.priceBreaks ?? [],
          stockByLocation: buildOrderedStock(input.stockByLocation, storeIds),
          images: input.images ?? [],
        },
      ],
    };
  }

  if (variantAxes.length > 0) {
    const combinations = buildVariantCombinations(variantAxes);
    if (combinations.length > MAX_PRODUCT_VARIANTS) {
      return {
        success: false,
        status: 400,
        message: `Option values produce more than ${MAX_PRODUCT_VARIANTS} variants.`,
      };
    }
    if (combinations.length !== variantInputs.length) {
      return {
        success: false,
        status: 400,
        message: "Variants must cover every option combination.",
      };
    }
  }

  const keys = new Set<string>();
  const skus = new Set<string>();
  const variants: ProductVariant[] = [];

  for (const item of variantInputs) {
    const expectedKey = getVariantKey(item.options, variantAxes);
    if (item.key !== expectedKey) {
      return {
        success: false,
        status: 400,
        message: "Variant key does not match its options.",
      };
    }
    if (keys.has(expectedKey)) {
      return {
        success: false,
        status: 400,
        message: "Variant options must be unique.",
      };
    }
    if (item.sku) {
      if (skus.has(item.sku)) {
        return {
          success: false,
          status: 400,
          message: "Variant SKU must be unique.",
        };
      }
      skus.add(item.sku);
    }
    if (
      allowedStoreIds &&
      item.stockByLocation.some(
        (stock) => !allowedStoreIds.has(stock.storeId.toLowerCase()),
      )
    ) {
      return {
        success: false,
        status: 403,
        message: STORE_ACCESS_DENIED_MESSAGE,
      };
    }
    if (
      !hasCompleteTenantStock(
        validationStoreIds.map((storeId) => storeId.toString()),
        item.stockByLocation,
      )
    ) {
      return {
        success: false,
        status: 400,
        message: "Variant stock must include each of your locations exactly once.",
      };
    }

    keys.add(expectedKey);
    variants.push({
      key: expectedKey,
      options: item.options,
      ...(item.sku && { sku: item.sku }),
      prices: resolveProductPrices(item.prices),
      priceBreaks: item.priceBreaks ?? [],
      stockByLocation: buildOrderedStock(item.stockByLocation, storeIds),
      images: item.images ?? [],
      ...(item.costPriceKobo !== undefined && {
        costPriceKobo: item.costPriceKobo,
      }),
    });
  }

  return { success: true, variants, variantAxes };
};

const findClaimedProductImages = async (
  publicIds: string[],
  excludeProductId?: Types.ObjectId,
) => {
  if (publicIds.length === 0) return null;
  const filter: QueryFilter<IProduct> = {
    $or: [
      { "images.publicId": { $in: publicIds } },
      { "variants.images.publicId": { $in: publicIds } },
    ],
  };
  if (excludeProductId) filter._id = { $ne: excludeProductId };
  return productModel.exists(filter);
};

const cleanupUploadedProductImages = async (
  publicIds: string[],
  context = "product creation failed",
) => {
  const uniquePublicIds = [...new Set(publicIds)];
  const cleanup = await Promise.allSettled(
    uniquePublicIds.map((publicId) => deleteFromCloudinary(publicId)),
  );
  cleanup.forEach((result, index) => {
    if (result.status === "rejected") {
      logger.error(
        { err: result.reason, publicId: uniquePublicIds[index] },
        `Failed to remove product images after ${context}`,
      );
    }
  });
};

export const createProductService = async (
  tenantId: string,
  input: CreateProductInput,
  canSeeCost = true,
  actorId?: string,
  scope: StoreScope = null,
): Promise<CreateProductResult> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const stores = await storeModel
    .find({ tenantId: tenantObjectId })
    .select("_id")
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  const storeIds = stores.map((store) => store._id);
  const allowedStoreIds =
    scope === null
      ? undefined
      : new Set(
          storeIds
            .map((id) => id.toString())
            .filter((id) => isStoreInScope(scope, id)),
        );
  const scopeStoreIds = allowedStoreIds
    ? storeIds.filter((id) => allowedStoreIds.has(id.toString()))
    : storeIds;
  if (scope !== null && scopeStoreIds.length === 0) {
    return storeAccessDenied();
  }
  if (
    allowedStoreIds &&
    input.reorderPoints?.some(
      (point) => !allowedStoreIds.has(point.storeId.toLowerCase()),
    )
  ) {
    return storeAccessDenied();
  }

  const normalized = normalizeProductVariants(
    input,
    storeIds,
    scope === null ? storeIds : scopeStoreIds,
    allowedStoreIds,
  );
  if (!normalized.success) return normalized;

  const allImages = normalized.variants.flatMap((variant) => variant.images);
  for (const variant of normalized.variants) {
    const imageError = validateProductImageSet(variant.images, tenantId);
    if (imageError) {
      return { success: false, status: 400, message: imageError };
    }
  }

  const publicIds = allImages.map((image) => image.publicId);
  if (new Set(publicIds).size !== publicIds.length) {
    return {
      success: false,
      status: 400,
      message: "Product images must be unique.",
    };
  }
  if (await findClaimedProductImages(publicIds)) {
    return {
      success: false,
      status: 409,
      message: "An image is already attached to another product.",
    };
  }

  const summaries = deriveProductSummaries(normalized.variants, storeIds);

  try {
    const product = await productModel.create({
      tenantId: tenantObjectId,
      name: input.name,
      category: input.category,
      sellingUnit: input.sellingUnit,
      prices: summaries.prices,
      priceBreaks: summaries.priceBreaks,
      stockByLocation: summaries.stockByLocation,
      reorderPoints: input.reorderPoints ?? [],
      ...(input.costPriceKobo !== undefined && {
        costPriceKobo: input.costPriceKobo,
      }),
      unitPriceKobo: summaries.unitPriceKobo,
      currency: PRODUCT_CURRENCY,
      quantityInStock: summaries.quantityInStock,
      damagedQuantity: summaries.damagedQuantity,
      storeId: scope === null ? storeIds[0] : scopeStoreIds[0],
      images: summaries.images,
      variantAxes: normalized.variantAxes,
      variants: normalized.variants,
    });
    await bumpListGeneration("products");
    await recordAudit({
      tenantId,
      actorId,
      action: "product_created",
      targetType: "product",
      targetId: product._id.toString(),
      summary: `Added ${product.name}`,
      metadata: {
        variants: product.variants?.length ?? 1,
        stock: product.quantityInStock,
      },
    });
    if (!canSeeCost) {
      product.costPriceKobo = undefined;
      for (const variant of product.variants ?? []) {
        variant.costPriceKobo = undefined;
      }
    }
    void refreshCatalogueIndex({
      tenantId,
      kind: "product",
      id: product._id.toString(),
    });
    return { success: true, product };
  } catch (error) {
    // Images were uploaded before the product was created. Remove them so a
    // failed create does not leave unclaimed assets behind.
    await cleanupUploadedProductImages(publicIds);
    throw error;
  }
};

const getTenantStockThresholds = async (tenantId: Types.ObjectId) => {
  const stores = await storeModel
    .find({ tenantId })
    .select("_id lowStockThreshold")
    .lean();
  return new Map(
    stores.map((store) => [
      store._id.toString(),
      typeof store.lowStockThreshold === "number"
        ? store.lowStockThreshold
        : DEFAULT_LOW_STOCK_THRESHOLD,
    ]),
  );
};

export const getProductsService = async (
  tenantId: string,
  query: ListProductsQuery,
  canSeeCost = true,
  scope: StoreScope = null,
): Promise<ProductListResult> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const filter = buildProductFilter(query, tenantObjectId);
  const sort = buildProductSort(query);

  const thresholds = await getTenantStockThresholds(tenantObjectId);

  const startIndex = (query.page - 1) * query.limit;
  const items: ListedProduct[] = [];
  const summary: ProductListSummary = {
    totalProducts: 0,
    outOfStock: 0,
    lowStock: 0,
    healthyStock: 0,
    totalUnits: 0,
  };
  let matched = 0;

  const cursor = productModel
    .find(filter)
    .select(PRODUCT_LIST_FIELDS)
    .sort(sort)
    .lean()
    .cursor();

  // One streaming pass builds both the stock summary (all filter matches) and
  // the requested page, so paging never loads the whole catalog into memory.
  for await (const document of cursor) {
    const item = toListItem(
      document as unknown as LeanProduct,
      thresholds,
      canSeeCost,
      scope,
    );

    summary.totalProducts++;
    summary.totalUnits += item.quantityInStock;
    if (item.stockStatus === "out") summary.outOfStock++;
    else if (item.stockStatus === "low") summary.lowStock++;
    else summary.healthyStock++;

    if (
      query.stockStatus !== "all" &&
      item.stockStatus !== query.stockStatus
    ) {
      continue;
    }

    if (matched >= startIndex && items.length < query.limit) items.push(item);
    matched++;
  }

  return {
    items,
    pagination: getPaginationMeta(query.page, query.limit, matched),
    summary,
  };
};

export const getProductService = async (
  tenantId: string,
  productId: string,
  canSeeCost = true,
  scope: StoreScope = null,
): Promise<GetProductResult> => {
  if (!Types.ObjectId.isValid(productId)) {
    return { success: false, status: 400, message: "Invalid product." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const product = await productModel
    .findOne({
      _id: new Types.ObjectId(productId),
      tenantId: tenantObjectId,
      archivedAt: { $exists: false },
    })
    .select(PRODUCT_DETAIL_FIELDS)
    .lean();

  if (!product) {
    return { success: false, status: 404, message: "Product not found." };
  }

  const thresholds = await getTenantStockThresholds(tenantObjectId);
  const item = toListItem(
    product as unknown as LeanProduct,
    thresholds,
    canSeeCost,
    scope,
  );

  return {
    success: true,
    product: { ...item, updatedAt: product.updatedAt },
  };
};

/**
 * Keeps stock recorded at locations outside a scoped editor's access: only
 * their assigned locations take the submitted values, everything else is
 * copied from the existing product so an edit never wipes other shops' stock.
 */
const mergeOutsideScopeStock = (
  variants: ProductVariant[],
  existing: LeanProduct,
  allowedStoreIds: Set<string>,
): ProductVariant[] =>
  variants.map((variant) => {
    const existingVariant = (existing.variants ?? []).find(
      (item) => item.key === variant.key,
    );
    const sourceRows = existingVariant
      ? existingVariant.stockByLocation
      : (existing.variants ?? []).length === 0
        ? existing.stockByLocation
        : [];
    const existingByKey = new Map(
      sourceRows.map((row) => [
        `${row.storeId.toString()}:${row.condition ?? "new"}`,
        row,
      ]),
    );
    const merged = variant.stockByLocation.map((row) => {
      const key = `${row.storeId.toString()}:${row.condition ?? "new"}`;
      if (allowedStoreIds.has(row.storeId.toString())) return row;
      const existingRow = existingByKey.get(key);
      if (!existingRow) return row;
      return {
        ...row,
        quantity: existingRow.quantity,
        ...(existingRow.binLocation && { binLocation: existingRow.binLocation }),
      };
    });
    return { ...variant, stockByLocation: merged };
  });

export const updateProductService = async (
  tenantId: string,
  productId: string,
  input: UpdateProductInput,
  canSeeCost = true,
  actorId?: string,
  scope: StoreScope = null,
): Promise<UpdateProductResult> => {
  if (!Types.ObjectId.isValid(productId)) {
    return { success: false, status: 400, message: "Invalid product." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const productObjectId = new Types.ObjectId(productId);
  const existing = (await productModel
    .findOne({
      _id: productObjectId,
      tenantId: tenantObjectId,
      archivedAt: { $exists: false },
    })
    .lean()) as unknown as LeanProduct;

  if (!existing) {
    return { success: false, status: 404, message: "Product not found." };
  }

  const stores = await storeModel
    .find({ tenantId: tenantObjectId })
    .select("_id")
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  const storeIds = stores.map((store) => store._id);
  const allowedStoreIds =
    scope === null
      ? undefined
      : new Set(
          storeIds
            .map((id) => id.toString())
            .filter((id) => isStoreInScope(scope, id)),
        );
  const scopeStoreIds = allowedStoreIds
    ? storeIds.filter((id) => allowedStoreIds.has(id.toString()))
    : storeIds;
  if (scope !== null && scopeStoreIds.length === 0) {
    return storeAccessDenied();
  }
  if (
    allowedStoreIds &&
    input.reorderPoints?.some(
      (point) => !allowedStoreIds.has(point.storeId.toLowerCase()),
    )
  ) {
    return storeAccessDenied();
  }

  const existingStock = existing.stockByLocation.map((stock) => ({
    storeId: stock.storeId.toString(),
    quantity: stock.quantity,
    condition: stock.condition ?? "new",
    ...(stock.binLocation && { binLocation: stock.binLocation }),
  }));
  const visibleExistingStock = allowedStoreIds
    ? existingStock.filter((stock) => allowedStoreIds.has(stock.storeId))
    : existingStock;

  const normalized = normalizeProductVariants(
    input.variants !== undefined
      ? input
      : {
          ...input,
          prices: input.prices ?? existing.prices,
          priceBreaks: input.priceBreaks ?? existing.priceBreaks ?? [],
          stockByLocation: input.stockByLocation ?? visibleExistingStock,
          images: input.images ?? existing.images,
        },
    storeIds,
    scope === null ? storeIds : scopeStoreIds,
    allowedStoreIds,
  );
  if (!normalized.success) return normalized;

  const variantAxes = normalized.variantAxes;
  const variants = allowedStoreIds
    ? mergeOutsideScopeStock(
        normalized.variants,
        existing,
        allowedStoreIds,
      )
    : normalized.variants;
  const allImages = variants.flatMap((variant) => variant.images);
  for (const variant of variants) {
    const imageError = validateProductImageSet(variant.images, tenantId);
    if (imageError) {
      return { success: false, status: 400, message: imageError };
    }
  }

  const publicIds = allImages.map((image) => image.publicId);
  if (new Set(publicIds).size !== publicIds.length) {
    return {
      success: false,
      status: 400,
      message: "Product images must be unique.",
    };
  }
  if (await findClaimedProductImages(publicIds, productObjectId)) {
    return {
      success: false,
      status: 409,
      message: "An image is already attached to another product.",
    };
  }

  const summaries = deriveProductSummaries(variants, storeIds);
  const oldIds = [
    ...(existing.images ?? []),
    ...(existing.variants ?? []).flatMap((variant) => variant.images ?? []),
  ].map((image) => image.publicId);
  const newlyAddedIds = publicIds.filter((id) => !oldIds.includes(id));
  const removedIds = oldIds.filter((id) => !publicIds.includes(id));

  const update: UpdateQuery<IProduct> = { $set: {} };
  if (input.name !== undefined) update.$set!.name = input.name;
  if (input.category !== undefined) update.$set!.category = input.category;
  if (input.sellingUnit !== undefined) {
    update.$set!.sellingUnit = input.sellingUnit;
  }
  update.$set!.prices = summaries.prices;
  update.$set!.priceBreaks = summaries.priceBreaks;
  update.$set!.stockByLocation = summaries.stockByLocation;
  update.$set!.unitPriceKobo = summaries.unitPriceKobo;
  update.$set!.quantityInStock = summaries.quantityInStock;
  update.$set!.damagedQuantity = summaries.damagedQuantity;
  update.$set!.images = summaries.images;
  update.$set!.variantAxes = variantAxes;
  update.$set!.variants = variants;
  if (input.costPriceKobo !== undefined) {
    update.$set!.costPriceKobo = input.costPriceKobo;
  }
  if (input.reorderPoints !== undefined) {
    update.$set!.reorderPoints =
      allowedStoreIds && scope !== null
        ? [
            ...input.reorderPoints,
            ...(existing.reorderPoints ?? [])
              .filter((point) => !allowedStoreIds.has(point.storeId.toString()))
              .map((point) => ({
                storeId: point.storeId.toString(),
                value: point.value,
              })),
          ]
        : input.reorderPoints;
  }

  try {
    const product = await productModel.findOneAndUpdate(
      { _id: productObjectId, tenantId: tenantObjectId },
      update,
      { returnDocument: "after" },
    );
    if (!product) {
      return { success: false, status: 404, message: "Product not found." };
    }

    if (removedIds.length > 0) {
      await cleanupUploadedProductImages(removedIds, "product image removal");
    }

    await bumpListGeneration("products");

    // The product-level prices mirror the first variant, so a change to any
    // other variant is invisible there - compare every variant too.
    const priceChanged =
      JSON.stringify(existing.prices) !== JSON.stringify(summaries.prices) ||
      JSON.stringify((existing.variants ?? []).map((variant) => variant.prices)) !==
        JSON.stringify(variants.map((variant) => variant.prices));
    const costSnapshot = (row: {
      costPriceKobo?: number;
      variants?: Array<{ costPriceKobo?: number }>;
    }) => ({
      cost: row.costPriceKobo ?? null,
      variants: (row.variants ?? []).map((variant) => variant.costPriceKobo ?? null),
    });
    const costChanged =
      JSON.stringify(costSnapshot(existing)) !==
      JSON.stringify(costSnapshot(product));

    await recordAudit({
      tenantId,
      actorId,
      action: priceChanged
        ? "product_price_changed"
        : costChanged
          ? "product_cost_changed"
          : "product_updated",
      targetType: "product",
      targetId: productId,
      summary: priceChanged
        ? `Changed the price of ${product.name}`
        : costChanged
          ? `Changed the cost price of ${product.name}`
          : `Edited ${product.name}`,
      metadata: {
        priceChanged,
        costChanged,
        fields: Object.keys(input).join(", "),
      },
    });
    if (!canSeeCost) {
      product.costPriceKobo = undefined;
      for (const variant of product.variants ?? []) {
        variant.costPriceKobo = undefined;
      }
    }
    void refreshCatalogueIndex({
      tenantId,
      kind: "product",
      id: product._id.toString(),
    });
    return { success: true, product };
  } catch (error) {
    await cleanupUploadedProductImages(newlyAddedIds, "product update failed");
    throw error;
  }
};

export const archiveProductService = async (
  tenantId: string,
  productId: string,
  purge = false,
  actorId?: string,
): Promise<ArchiveProductResult> => {
  if (!Types.ObjectId.isValid(productId)) {
    return { success: false, status: 400, message: "Invalid product." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const productObjectId = new Types.ObjectId(productId);
  const product = (await productModel
    .findOne({
      _id: productObjectId,
      tenantId: tenantObjectId,
      archivedAt: { $exists: false },
    })
    .lean()) as unknown as LeanProduct;

  if (!product) {
    return { success: false, status: 404, message: "Product not found." };
  }

  const publicIds = [
    ...(product.images ?? []),
    ...(product.variants ?? []).flatMap((variant) => variant.images ?? []),
  ].map((image) => image.publicId);

  if (purge) {
    await productModel.deleteOne({
      _id: productObjectId,
      tenantId: tenantObjectId,
    });
    await cleanupUploadedProductImages(publicIds, "product purge");
    await bumpListGeneration("products");
    await recordAudit({
      tenantId,
      actorId,
      action: "product_archived",
      targetType: "product",
      targetId: productId,
      summary: `Permanently deleted ${product.name}`,
      metadata: { purge: true },
    });
    void refreshCatalogueIndex({
      tenantId,
      kind: "product",
      id: productId,
    });
    return { success: true, archived: false };
  }

  await productModel.updateOne(
    { _id: productObjectId, tenantId: tenantObjectId },
    { $set: { archivedAt: new Date() } },
  );
  await bumpListGeneration("products");
  await recordAudit({
    tenantId,
    actorId,
    action: "product_archived",
    targetType: "product",
    targetId: productId,
    summary: `Archived ${product.name}`,
    metadata: { purge: false },
  });
  void refreshCatalogueIndex({ tenantId, kind: "product", id: productId });
  return { success: true, archived: true };
};

export const restoreProductService = async (
  tenantId: string,
  productId: string,
  actorId?: string,
): Promise<RestoreProductResult> => {
  if (!Types.ObjectId.isValid(productId)) {
    return { success: false, status: 400, message: "Invalid product." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const product = await productModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(productId),
      tenantId: tenantObjectId,
      archivedAt: { $exists: true },
    },
    { $unset: { archivedAt: "" } },
    { returnDocument: "after" },
  );

  if (!product) {
    return {
      success: false,
      status: 404,
      message: "Archived product not found.",
    };
  }
  await bumpListGeneration("products");
  await recordAudit({
    tenantId,
    actorId,
    action: "product_restored",
    targetType: "product",
    targetId: productId,
    summary: `Restored ${product.name}`,
  });
  void refreshCatalogueIndex({ tenantId, kind: "product", id: productId });
  return { success: true, product };
};
