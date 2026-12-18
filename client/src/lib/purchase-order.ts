import type { ProductListItem } from "@/types";

/**
 * Client-side helpers for supplier purchase orders. Pure functions so the
 * form preview and the receive dialog share one set of rules with the tests.
 */

export const nairaToKobo = (naira: string): number => {
  const value = Number(naira);
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100);
};

export const resolvePurchaseUnitCostKobo = (
  product: ProductListItem,
  variantKey: string,
): number => {
  const variant =
    product.variants.find((entry) => entry.key === variantKey) ??
    product.variants[0];
  return variant?.costPriceKobo ?? product.costPriceKobo ?? 0;
};

export const summarizePurchaseOrderLines = (
  lines: Array<{ quantity: number; unitCostKobo: number }>,
): { subtotalKobo: number; totalUnits: number } => ({
  subtotalKobo: lines.reduce(
    (total, line) => total + line.unitCostKobo * line.quantity,
    0,
  ),
  totalUnits: lines.reduce((total, line) => total + line.quantity, 0),
});

export const purchaseOrderProgressPercent = (
  ordered: number,
  received: number,
): number => {
  if (ordered <= 0) return 0;
  return Math.min(100, Math.round((Math.max(0, received) / ordered) * 100));
};

export type ReceiptInputResult =
  | { success: true; items: Array<{ index: number; quantity: number }> }
  | { success: false; message: string };

/**
 * Turns per-line quantity inputs (keyed by order line index) into the receipt
 * payload. Blank inputs are skipped so a partial delivery only sends what
 * actually arrived.
 */
export const buildReceiptLines = (
  orderLines: Array<{ quantity: number; receivedQuantity: number }>,
  inputs: Record<number, string>,
): ReceiptInputResult => {
  const items: Array<{ index: number; quantity: number }> = [];
  for (let index = 0; index < orderLines.length; index += 1) {
    const raw = (inputs[index] ?? "").trim();
    if (!raw) continue;
    const quantity = Number(raw);
    if (!Number.isInteger(quantity) || quantity < 1) {
      return {
        success: false,
        message: "Received quantities must be whole numbers above zero.",
      };
    }
    const line = orderLines[index];
    const remaining = line.quantity - line.receivedQuantity;
    if (remaining <= 0) {
      return {
        success: false,
        message: "That line is already fully received.",
      };
    }
    if (quantity > remaining) {
      return {
        success: false,
        message: `Only ${remaining} left to receive on that line.`,
      };
    }
    items.push({ index, quantity });
  }
  if (items.length === 0) {
    return { success: false, message: "Enter at least one quantity received." };
  }
  return { success: true, items };
};
