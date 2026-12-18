import type { PurchaseOrderStatus } from "../types/purchase-order.js";

export type PurchaseOrderLineTotals = {
  quantity: number;
  unitCostKobo: number;
};

export type PurchaseOrderLineProgress = {
  quantity: number;
  receivedQuantity: number;
};

export const formatPurchaseOrderReference = (sequence: number): string =>
  `PO-${String(Math.max(1, Math.trunc(sequence))).padStart(4, "0")}`;

export const computePurchaseOrderTotals = (
  items: PurchaseOrderLineTotals[],
): { subtotalKobo: number } => ({
  subtotalKobo: items.reduce(
    (total, item) => total + item.unitCostKobo * item.quantity,
    0,
  ),
});

export const purchaseOrderProgress = (
  items: PurchaseOrderLineProgress[],
): { ordered: number; received: number; percent: number } => {
  const ordered = items.reduce((total, item) => total + item.quantity, 0);
  const received = items.reduce(
    (total, item) => total + Math.min(item.receivedQuantity, item.quantity),
    0,
  );
  return {
    ordered,
    received,
    percent: ordered > 0 ? Math.round((received / ordered) * 100) : 0,
  };
};

export type ReceiptLine = { index: number; quantity: number };

export type ReceiptPlan =
  | {
      success: true;
      lines: ReceiptLine[];
      status: Extract<
        PurchaseOrderStatus,
        "partially_received" | "received"
      >;
    }
  | { success: false; message: string };

/**
 * Validates a receipt against the order lines. Indices are used rather than
 * product ids because one order may list the same product twice.
 */
export const planPurchaseOrderReceipt = (
  items: PurchaseOrderLineProgress[],
  receipts: ReceiptLine[],
): ReceiptPlan => {
  if (receipts.length === 0) {
    return { success: false, message: "Enter at least one quantity received." };
  }

  const seen = new Set<number>();
  for (const receipt of receipts) {
    if (!Number.isInteger(receipt.index) || receipt.index < 0) {
      return { success: false, message: "Invalid order line." };
    }
    if (receipt.index >= items.length) {
      return { success: false, message: "Invalid order line." };
    }
    if (seen.has(receipt.index)) {
      return {
        success: false,
        message: "A line appears twice in the same receipt.",
      };
    }
    seen.add(receipt.index);

    const item = items[receipt.index];
    const remaining = item.quantity - item.receivedQuantity;
    if (!Number.isInteger(receipt.quantity) || receipt.quantity < 1) {
      return {
        success: false,
        message: "Received quantities must be whole numbers above zero.",
      };
    }
    if (receipt.quantity > remaining) {
      return {
        success: false,
        message: `Only ${remaining} left to receive on that line.`,
      };
    }
  }

  const updated = items.map((item, index) => {
    const receipt = receipts.find((entry) => entry.index === index);
    return {
      quantity: item.quantity,
      receivedQuantity: item.receivedQuantity + (receipt?.quantity ?? 0),
    };
  });
  const complete = updated.every(
    (item) => item.receivedQuantity >= item.quantity,
  );

  return {
    success: true,
    lines: receipts.map((receipt) => ({
      index: receipt.index,
      quantity: receipt.quantity,
    })),
    status: complete ? "received" : "partially_received",
  };
};
