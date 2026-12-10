export const CATEGORY_TYPES = [
  "fabrics",
  "electronics",
  "phones",
  "provision",
] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];

export const STORE_TYPES = ["shop", "warehouse"] as const;
export type StoreType = (typeof STORE_TYPES)[number];

// A location with this many units or fewer is considered low on stock.
export const DEFAULT_LOW_STOCK_THRESHOLD = 10;
export const MAX_LOW_STOCK_THRESHOLD = 1_000_000;
