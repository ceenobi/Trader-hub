import { formatDate, formatKobo } from "@/lib/utils";
import type {
  ProductListItem,
  PurchaseOrderDetail,
  RestockSuggestion,
} from "@/types";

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
  orderLines: Array<{
    quantity: number;
    receivedQuantity: number;
    cancelledQuantity?: number;
  }>,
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
    const remaining =
      line.quantity - line.receivedQuantity - (line.cancelledQuantity ?? 0);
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

/**
 * Turns per-line return inputs into the payload for a supplier return.
 * Blank inputs are skipped, matching receipts.
 */
export const buildReturnLines = (
  orderLines: Array<{
    receivedQuantity: number;
    returnedQuantity?: number;
  }>,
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
        message: "Returned quantities must be whole numbers above zero.",
      };
    }
    const line = orderLines[index];
    const available = line.receivedQuantity - (line.returnedQuantity ?? 0);
    if (available <= 0) {
      return {
        success: false,
        message: "That line has no received stock left to return.",
      };
    }
    if (quantity > available) {
      return {
        success: false,
        message: `Only ${available} left to return on that line.`,
      };
    }
    items.push({ index, quantity });
  }
  if (items.length === 0) {
    return { success: false, message: "Enter at least one quantity to return." };
  }
  return { success: true, items };
};

/**
 * Turns per-line cancel inputs into the payload for cancelling unreceived
 * quantities. Blank inputs are skipped so a trader can cancel only some lines.
 */
export const buildCancellationLines = (
  orderLines: Array<{
    quantity: number;
    receivedQuantity: number;
    cancelledQuantity?: number;
  }>,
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
        message: "Cancelled quantities must be whole numbers above zero.",
      };
    }
    const line = orderLines[index];
    const remaining =
      line.quantity - line.receivedQuantity - (line.cancelledQuantity ?? 0);
    if (remaining <= 0) {
      return {
        success: false,
        message: "That line has nothing left to cancel.",
      };
    }
    if (quantity > remaining) {
      return {
        success: false,
        message: `Only ${remaining} left to cancel on that line.`,
      };
    }
    items.push({ index, quantity });
  }
  if (items.length === 0) {
    return { success: false, message: "Enter at least one quantity to cancel." };
  }
  return { success: true, items };
};

/** Plain-text order the trader can send a supplier over WhatsApp. */
export const buildPurchaseOrderShareMessage = (
  order: Pick<
    PurchaseOrderDetail,
    "reference" | "items" | "subtotalKobo" | "store" | "expectedAt" | "note"
  >,
): string => {
  const lines = order.items.map(
    (item, index) =>
      `${index + 1}. ${item.name} — ${item.quantity} × ${formatKobo(item.unitCostKobo)} = ${formatKobo(item.lineTotalKobo)}`,
  );
  const parts = [
    `Purchase order ${order.reference}`,
    `Deliver to: ${order.store.location}`,
    "",
    ...lines,
    "",
    `Total: ${formatKobo(order.subtotalKobo)}`,
  ];
  if (order.expectedAt) {
    parts.push(`Expected: ${formatDate(order.expectedAt)}`);
  }
  if (order.note?.trim()) {
    parts.push("", `Note: ${order.note.trim()}`);
  }
  return parts.join("\n");
};

/** Link to the new purchase order form prefilled from a restock suggestion. */
export const purchaseOrderPrefillPath = (
  suggestion: RestockSuggestion,
): string => {
  const params = new URLSearchParams({
    productId: suggestion.productId,
    storeId: suggestion.storeId,
    quantity: String(suggestion.suggestedQuantity),
  });
  if (suggestion.lastSupplier?.supplierId) {
    params.set("supplierId", suggestion.lastSupplier.supplierId);
  }
  if (suggestion.unitCostKobo > 0) {
    params.set("unitCost", String(suggestion.unitCostKobo / 100));
  }
  return `/dashboard/purchase-orders/new?${params.toString()}`;
};
