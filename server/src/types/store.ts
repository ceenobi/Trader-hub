export const CATEGORY_TYPES = [
  "fabrics",
  "electronics",
  "phones",
  "provision",
  "fashion",
  "footwear",
  "bags",
  "cosmetics",
  "jewelry",
  "foodstuff",
  "beverages",
  "home",
  "furniture",
  "hardware",
  "building",
  "automotive",
  "pharmacy",
  "stationery",
  "agriculture",
  "services",
] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];

export const STORE_TYPES = ["shop", "warehouse"] as const;
export type StoreType = (typeof STORE_TYPES)[number];

// Business-level assets (logo) live outside the product folder so the product
// orphan sweep never deletes them.
export const BUSINESS_UPLOAD_FOLDER = "ownashop/business";

// A location with this many units or fewer is considered low on stock.
export const DEFAULT_LOW_STOCK_THRESHOLD = 10;
export const MAX_LOW_STOCK_THRESHOLD = 1_000_000;

// How many days a restock normally takes to arrive. Stock that will run out
// inside this window is worth alerting the owner about before it is gone.
export const DEFAULT_LEAD_TIME_DAYS = 7;
export const MAX_LEAD_TIME_DAYS = 365;

// Assets uploaded before the Ownashop rename live under the old folder.
export const LEGACY_BUSINESS_UPLOAD_FOLDER = "ojahub/business";
