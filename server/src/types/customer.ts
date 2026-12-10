export const CUSTOMER_PRICE_PROFILES = [
  "retail",
  "semiWholesale",
  "bulkImporter",
] as const;
export type CustomerPriceProfile = (typeof CUSTOMER_PRICE_PROFILES)[number];

export const CUSTOMER_PRICE_PROFILE_LABELS: Record<
  CustomerPriceProfile,
  string
> = {
  retail: "Retail",
  semiWholesale: "Semi-wholesale",
  bulkImporter: "Bulk importer",
};
