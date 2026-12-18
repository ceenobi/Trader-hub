import type { Types } from "mongoose";

export type PickListItem = {
  key: string;
  productId: string;
  variantKey: string | null;
  name: string;
  sku: string | null;
  quantity: number;
  binLocation: string | null;
};

export type InvoicePickList = {
  storeId: string;
  location: string;
  shop: string;
  items: PickListItem[];
};

type StockRow = {
  storeId: Types.ObjectId;
  condition?: string;
  binLocation?: string;
};

export type StockBinSource = {
  stockByLocation: StockRow[];
  variants?: Array<{
    key: string;
    stockByLocation: StockRow[];
  }>;
};

export type PickSourceProduct = StockBinSource & {
  _id: Types.ObjectId;
};

/**
 * Shelf/bin code for a product (or one of its variants) at a location.
 * Prefers the sellable ("new") row and falls back to any row with a code.
 */
export const findStockBinLocation = (
  product: StockBinSource,
  storeId: string,
  variantKey?: string | null,
): string | undefined => {
  const variant = variantKey
    ? product.variants?.find((entry) => entry.key === variantKey)
    : undefined;
  const rows = variant?.stockByLocation ?? product.stockByLocation;
  const matches = rows.filter(
    (row) =>
      row.storeId.toString() === storeId &&
      typeof row.binLocation === "string" &&
      row.binLocation.trim().length > 0,
  );
  const preferred =
    matches.find((row) => (row.condition ?? "new") === "new") ?? matches[0];
  return preferred?.binLocation?.trim() || undefined;
};

/**
 * Build the shelf-ordered picking checklist for an invoice. Duplicate lines
 * for the same product/variant are merged so staff pick the total quantity
 * once, and items with a shelf code come first in shelf order.
 */
export const buildInvoicePickList = (
  invoice: {
    storeId: Types.ObjectId;
    items: Array<{
      productId: Types.ObjectId;
      variantKey?: string;
      name: string;
      sku?: string;
      quantity: number;
    }>;
  },
  products: PickSourceProduct[],
  store: { location: string; shop: string } | null,
): InvoicePickList => {
  const byId = new Map(
    products.map((product) => [product._id.toString(), product]),
  );
  const grouped = new Map<string, PickListItem>();
  for (const item of invoice.items) {
    const productId = item.productId.toString();
    const variantKey = item.variantKey ?? null;
    const key = `${productId}:${variantKey ?? ""}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.quantity += item.quantity;
      if (!existing.sku && item.sku) existing.sku = item.sku;
      continue;
    }
    const product = byId.get(productId);
    grouped.set(key, {
      key,
      productId,
      variantKey,
      name: item.name,
      sku: item.sku ?? null,
      quantity: item.quantity,
      binLocation:
        (product &&
          findStockBinLocation(
            product,
            invoice.storeId.toString(),
            variantKey,
          )) ||
        null,
    });
  }

  const items = [...grouped.values()].sort((a, b) => {
    const binA = a.binLocation ?? "";
    const binB = b.binLocation ?? "";
    if (binA !== binB) {
      if (!binA) return 1;
      if (!binB) return -1;
      return binA.localeCompare(binB, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    }
    return a.name.localeCompare(b.name);
  });

  return {
    storeId: invoice.storeId.toString(),
    location: store?.location ?? "Main location",
    shop: store?.shop ?? "shop",
    items,
  };
};
