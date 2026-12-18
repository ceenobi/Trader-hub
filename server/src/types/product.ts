export const PRODUCT_SELLING_UNITS = [
  "piece",
  "bundle",
  "carton",
  "pack",
  "yard",
  "bag",
] as const;

export type ProductSellingUnit = (typeof PRODUCT_SELLING_UNITS)[number];

export const PRODUCT_STOCK_CONDITIONS = ["new", "damaged"] as const;
export type ProductStockCondition = (typeof PRODUCT_STOCK_CONDITIONS)[number];

export const STOCK_ADJUSTMENT_REASONS = [
  "damaged",
  "lost",
  "expired",
  "correction",
  "stocktake",
  // Goods received against a supplier purchase order.
  "restock",
  // Received goods sent back to the supplier.
  "supplier_return",
] as const;
export type StockAdjustmentReason = (typeof STOCK_ADJUSTMENT_REASONS)[number];

export const STOCK_TRANSFER_STATUSES = [
  "requested",
  "in_transit",
  "received",
  "cancelled",
] as const;
export type StockTransferStatus = (typeof STOCK_TRANSFER_STATUSES)[number];

export const STOCK_TRANSFER_EVENT_TYPES = [
  "requested",
  "dispatched",
  "received",
  "cancelled",
] as const;
export type StockTransferEventType =
  (typeof STOCK_TRANSFER_EVENT_TYPES)[number];

export const STOCK_TRANSFER_CARRIERS = ["own_staff", "dispatch_rider"] as const;
export type StockTransferCarrier =
  (typeof STOCK_TRANSFER_CARRIERS)[number];

export const PRODUCT_CUSTOMER_PROFILES = [
  "retail",
  "semiWholesale",
  "bulkImporter",
] as const;

export type ProductCustomerProfile = (typeof PRODUCT_CUSTOMER_PROFILES)[number];

export const MAX_PRODUCT_IMAGES = 5;
export const PRODUCT_IMAGE_WIDTHS = [480, 800, 1200, 1600] as const;
export const PRODUCT_THUMBNAIL_SIZE = 112; // 56px slot at 2x density
export const MAX_PRODUCT_PRICE_BREAKS = 20;
export const MAX_VARIANT_AXES = 3;
export const MAX_VARIANT_VALUES_PER_AXIS = 10;
export const MAX_PRODUCT_VARIANTS = 50;
export const PRODUCT_UPLOAD_FOLDER = "ownashop/products";

// Money is stored as an integer number of kobo (1 NGN = 100 kobo), matching
// the subscription plans and Paystack's amount format.
export const PRODUCT_CURRENCY = "NGN" as const;
export type ProductCurrency = typeof PRODUCT_CURRENCY;
export const MAX_PRODUCT_PRICE_KOBO = 1_000_000_000; // NGN 10,000,000

export const DEFAULT_PRODUCT_PAGE_SIZE = 20;
export const MAX_PRODUCT_PAGE_SIZE = 100;
export const PRODUCT_STOCK_FILTERS = ["all", "out", "low", "healthy"] as const;
export type ProductStockFilter = (typeof PRODUCT_STOCK_FILTERS)[number];
export const PRODUCT_SORT_FIELDS = [
  "createdAt",
  "name",
  "price",
  "stock",
] as const;
export type ProductSortField = (typeof PRODUCT_SORT_FIELDS)[number];

// Assets uploaded before the Ownashop rename live under the old folder. Kept
// so existing product images can still be validated and deleted.
export const LEGACY_PRODUCT_UPLOAD_FOLDER = "ojahub/products";
