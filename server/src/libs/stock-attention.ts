export type StockAttentionRow = {
  storeId: { toString(): string } | string;
  quantity: number;
  condition?: string;
};

export type StockAttentionProduct = {
  stockByLocation?: StockAttentionRow[];
  reorderPoints?: Array<{
    storeId: { toString(): string } | string;
    value: number;
  }>;
};

const storeIdOf = (value: { toString(): string } | string): string =>
  typeof value === "string" ? value : value.toString();

const thresholdFor = (
  product: StockAttentionProduct,
  storeId: string,
  thresholds: Map<string, number>,
  defaultThreshold: number,
): number => {
  const reorderPoint = product.reorderPoints?.find(
    (point) => storeIdOf(point.storeId) === storeId,
  );
  return reorderPoint?.value ?? thresholds.get(storeId) ?? defaultThreshold;
};

/**
 * Whether a product needs stock attention: sellable (new) units are empty
 * everywhere, or at/under a location's reorder point or store threshold.
 * Damaged rows never trigger or hide the warning.
 */
export const productNeedsStockAttention = (
  product: StockAttentionProduct,
  thresholds: Map<string, number>,
  defaultThreshold: number,
): { needsAttention: boolean; isOut: boolean } => {
  const rows = (product.stockByLocation ?? []).filter(
    (row) => (row.condition ?? "new") === "new",
  );
  if (rows.length === 0) return { needsAttention: false, isOut: false };

  const total = rows.reduce((sum, row) => sum + row.quantity, 0);
  if (total === 0) return { needsAttention: true, isOut: true };

  const needsAttention = rows.some(
    (row) =>
      row.quantity <=
      thresholdFor(
        product,
        storeIdOf(row.storeId),
        thresholds,
        defaultThreshold,
      ),
  );
  return { needsAttention, isOut: false };
};

/** Counts how many products need attention, and how many are fully out. */
export const summariseStockAttention = (
  products: StockAttentionProduct[],
  thresholds: Map<string, number>,
  defaultThreshold: number,
): { attention: number; out: number; low: number } => {
  let out = 0;
  let low = 0;
  for (const product of products) {
    const status = productNeedsStockAttention(
      product,
      thresholds,
      defaultThreshold,
    );
    if (status.isOut) out++;
    else if (status.needsAttention) low++;
  }
  return { attention: out + low, out, low };
};
