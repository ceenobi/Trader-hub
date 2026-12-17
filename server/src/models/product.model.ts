import mongoose, { Document, Schema } from "mongoose";
import {
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_PRICE_BREAKS,
  MAX_PRODUCT_PRICE_KOBO,
  MAX_PRODUCT_VARIANTS,
  MAX_VARIANT_AXES,
  PRODUCT_STOCK_CONDITIONS,
  type ProductStockCondition,
  MAX_VARIANT_VALUES_PER_AXIS,
  PRODUCT_CURRENCY,
  PRODUCT_SELLING_UNITS,
  type ProductCurrency,
  type ProductSellingUnit,
} from "../types/product.js";

export { PRODUCT_CURRENCY, PRODUCT_SELLING_UNITS } from "../types/product.js";
export type { ProductCurrency, ProductSellingUnit } from "../types/product.js";

export interface ProductImage {
  url: string;
  publicId: string;
  position: number;
  srcSet?: string;
  thumbnailUrl?: string;
}

export interface ProductPrices {
  retailPriceKobo: number;
  semiWholesalePriceKobo: number;
  bulkImporterPriceKobo: number;
}

export interface ProductPriceBreak {
  minimumQuantity: number;
  unitPriceKobo: number;
}

export interface ProductLocationStock {
  storeId: mongoose.Types.ObjectId;
  quantity: number;
  condition: ProductStockCondition;
  /** Free-form shelf, bin, or aisle code to help staff pick the right unit. */
  binLocation?: string;
}

export interface ProductReorderPoint {
  storeId: mongoose.Types.ObjectId;
  value: number;
}

export interface ProductVariantAxis {
  name: string;
  values: string[];
}

export interface ProductVariant {
  key: string;
  options: Record<string, string>;
  sku?: string;
  prices: ProductPrices;
  priceBreaks: ProductPriceBreak[];
  stockByLocation: ProductLocationStock[];
  images: ProductImage[];
  /** Optional override; falls back to the product's cost when unset. */
  costPriceKobo?: number;
}

export interface IProduct extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  // Retained as the legacy primary-location field for existing consumers.
  storeId: mongoose.Types.ObjectId;
  name: string;
  category: string;
  sellingUnit: ProductSellingUnit;
  prices: ProductPrices;
  priceBreaks: ProductPriceBreak[];
  stockByLocation: ProductLocationStock[];
  reorderPoints: ProductReorderPoint[];
  // What the product costs to stock; profit is each selling price minus this.
  costPriceKobo?: number;
  // Legacy price and total-stock fields; new writes mirror retail and total stock here.
  unitPriceKobo: number;
  currency: ProductCurrency;
  quantityInStock: number;
  damagedQuantity: number;
  archivedAt?: Date;
  lastLowStockAlertAt?: Date;
  images: ProductImage[];
  variantAxes: ProductVariantAxis[];
  variants: ProductVariant[];
  createdAt: Date;
  updatedAt: Date;
}

const productImageSchema = new Schema<ProductImage>(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
    position: { type: Number, required: true, min: 0, max: MAX_PRODUCT_IMAGES - 1 },
    srcSet: String,
    thumbnailUrl: String,
  },
  { _id: false },
);

const productPricesSchema = new Schema<ProductPrices>(
  {
    retailPriceKobo: {
      type: Number,
      min: 0,
      max: MAX_PRODUCT_PRICE_KOBO,
      required: true,
    },
    semiWholesalePriceKobo: {
      type: Number,
      min: 0,
      max: MAX_PRODUCT_PRICE_KOBO,
      required: true,
    },
    bulkImporterPriceKobo: {
      type: Number,
      min: 0,
      max: MAX_PRODUCT_PRICE_KOBO,
      required: true,
    },
  },
  { _id: false },
);

const productPriceBreakSchema = new Schema<ProductPriceBreak>(
  {
    minimumQuantity: {
      type: Number,
      required: true,
      min: 2,
      max: 1_000_000,
    },
    unitPriceKobo: {
      type: Number,
      required: true,
      min: 0,
      max: MAX_PRODUCT_PRICE_KOBO,
    },
  },
  { _id: false },
);

const productLocationStockSchema = new Schema<ProductLocationStock>(
  {
    storeId: {
      type: Schema.Types.ObjectId,
      ref: "Store",
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 0,
      max: 1_000_000_000,
    },
    condition: {
      type: String,
      enum: [...PRODUCT_STOCK_CONDITIONS],
      default: "new",
      required: true,
    },
    binLocation: { type: String, trim: true, maxlength: 40 },
  },
  { _id: false },
);

const productReorderPointSchema = new Schema<ProductReorderPoint>(
  {
    storeId: {
      type: Schema.Types.ObjectId,
      ref: "Store",
      required: true,
    },
    value: {
      type: Number,
      required: true,
      min: 0,
      max: 1_000_000_000,
    },
  },
  { _id: false },
);

const productVariantAxisSchema = new Schema<ProductVariantAxis>(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    values: {
      type: [String],
      required: true,
      validate: {
        validator: (values: string[]) =>
          values.length > 0 &&
          values.length <= MAX_VARIANT_VALUES_PER_AXIS &&
          new Set(values.map((value) => value.toLowerCase())).size ===
            values.length,
        message: "Variant option values must be unique.",
      },
    },
  },
  { _id: false },
);

const productVariantSchema = new Schema<ProductVariant>(
  {
    key: { type: String, required: true, trim: true },
    // Not required: a product with no variant options stores {}. Mongoose
    // minimizes empty objects, so older documents may have no value at all,
    // and a required path would fail the next time the product is saved
    // (for example when an invoice decrements stock).
    options: { type: Schema.Types.Mixed, default: {} },
    sku: { type: String, trim: true, maxlength: 80 },
    prices: { type: productPricesSchema, required: true },
    priceBreaks: { type: [productPriceBreakSchema], default: [] },
    stockByLocation: { type: [productLocationStockSchema], required: true },
    images: { type: [productImageSchema], default: [] },
    costPriceKobo: { type: Number, min: 0, max: MAX_PRODUCT_PRICE_KOBO },
  },
  // Keep options: {} instead of letting Mongoose drop the empty object.
  { minimize: false },
);

const ProductSchema: Schema<IProduct> = new Schema(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    storeId: {
      type: Schema.Types.ObjectId,
      ref: "Store",
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    sellingUnit: {
      type: String,
      enum: [...PRODUCT_SELLING_UNITS],
      required: true,
    },
    prices: {
      type: productPricesSchema,
      required: true,
    },
    priceBreaks: {
      type: [productPriceBreakSchema],
      default: [],
      validate: {
        validator: (breaks: ProductPriceBreak[]) =>
          breaks.length <= MAX_PRODUCT_PRICE_BREAKS &&
          new Set(breaks.map((priceBreak) => priceBreak.minimumQuantity)).size ===
            breaks.length,
        message: "Product price breaks must use distinct quantities.",
      },
    },
    stockByLocation: {
      type: [productLocationStockSchema],
      required: true,
      validate: {
        validator: (stocks: ProductLocationStock[]) =>
          stocks.length > 0 &&
          new Set(
            stocks.map(
              (stock) => `${stock.storeId.toString()}:${stock.condition ?? "new"}`,
            ),
          ).size === stocks.length,
        message: "Product stock must have one row per location and condition.",
      },
    },
    reorderPoints: {
      type: [productReorderPointSchema],
      default: [],
      validate: {
        validator: (points: ProductReorderPoint[]) =>
          new Set(points.map((point) => point.storeId.toString())).size ===
          points.length,
        message: "A product can have one reorder point per location.",
      },
    },
    costPriceKobo: { type: Number, min: 0, max: MAX_PRODUCT_PRICE_KOBO },
    unitPriceKobo: {
      type: Number,
      min: 0,
      max: MAX_PRODUCT_PRICE_KOBO,
      required: true,
    },
    currency: {
      type: String,
      enum: [PRODUCT_CURRENCY],
      default: PRODUCT_CURRENCY,
      required: true,
    },
    quantityInStock: {
      type: Number,
      min: 0,
      required: true,
    },
    damagedQuantity: {
      type: Number,
      min: 0,
      default: 0,
      required: true,
    },
    archivedAt: Date,
    lastLowStockAlertAt: Date,
    images: { type: [productImageSchema], default: [] },
    variantAxes: {
      type: [productVariantAxisSchema],
      default: [],
      validate: {
        validator: (axes: ProductVariantAxis[]) =>
          axes.length <= MAX_VARIANT_AXES,
        message: "A product can have at most 3 variant options.",
      },
    },
    variants: {
      type: [productVariantSchema],
      default: [],
      validate: {
        validator: (variants: ProductVariant[]) =>
          variants.length <= MAX_PRODUCT_VARIANTS &&
          new Set(variants.map((variant) => variant.key)).size ===
            variants.length,
        message: "Product variants must be unique.",
      },
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

ProductSchema.index({ storeId: 1 });
ProductSchema.index({ tenantId: 1, storeId: 1 });
ProductSchema.index({ tenantId: 1, "stockByLocation.storeId": 1 });
ProductSchema.index({ tenantId: 1, createdAt: -1 });
ProductSchema.index({ tenantId: 1, name: 1 });
ProductSchema.index({ tenantId: 1, category: 1 });
ProductSchema.index({ tenantId: 1, "prices.retailPriceKobo": 1 });

const productModel =
  mongoose.models.Product || mongoose.model<IProduct>("Product", ProductSchema);
export default productModel;
