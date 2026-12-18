import type { PurchaseOrderStatus } from "../types/purchase-order.js";

export type PurchaseOrderLineTotals = {
  quantity: number;
  unitCostKobo: number;
};

export type PurchaseOrderLineProgress = {
  quantity: number;
  receivedQuantity: number;
  cancelledQuantity?: number;
  returnedQuantity?: number;
};

export type LineQuantity = { index: number; quantity: number };
export type ReceiptLine = LineQuantity;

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
    const remaining =
      item.quantity - item.receivedQuantity - (item.cancelledQuantity ?? 0);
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
      cancelledQuantity: item.cancelledQuantity ?? 0,
    };
  });
  const complete = updated.every(
    (item) =>
      item.receivedQuantity >= item.quantity - item.cancelledQuantity,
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

export type ReturnPlan =
  | { success: true; lines: ReceiptLine[] }
  | { success: false; message: string };

/**
 * Validates a supplier return against what was received and not yet returned.
 * Stock availability is checked by the service because it depends on the
 * product's current shelf quantity.
 */
export const planPurchaseOrderReturn = (
  items: PurchaseOrderLineProgress[],
  returns: ReceiptLine[],
): ReturnPlan => {
  if (returns.length === 0) {
    return { success: false, message: "Enter at least one quantity to return." };
  }

  const seen = new Set<number>();
  for (const entry of returns) {
    if (!Number.isInteger(entry.index) || entry.index < 0) {
      return { success: false, message: "Invalid order line." };
    }
    if (entry.index >= items.length) {
      return { success: false, message: "Invalid order line." };
    }
    if (seen.has(entry.index)) {
      return {
        success: false,
        message: "A line appears twice in the same return.",
      };
    }
    seen.add(entry.index);

    const item = items[entry.index];
    const available = item.receivedQuantity - (item.returnedQuantity ?? 0);
    if (!Number.isInteger(entry.quantity) || entry.quantity < 1) {
      return {
        success: false,
        message: "Returned quantities must be whole numbers above zero.",
      };
    }
    if (entry.quantity > available) {
      return {
        success: false,
        message: `Only ${Math.max(0, available)} left to return on that line.`,
      };
    }
  }

  return {
    success: true,
    lines: returns.map((entry) => ({
      index: entry.index,
      quantity: entry.quantity,
    })),
  };
};

export type CancellationPlan =
  | {
      success: true;
      lines: ReceiptLine[];
      status: Extract<
        PurchaseOrderStatus,
        "ordered" | "partially_received" | "cancelled"
      >;
    }
  | { success: false; message: string };

/**
 * Validates a full or partial cancellation of unreceived quantities. When
 * `cancellations` is omitted every remaining unit is cancelled; when given,
 * only those quantities are cancelled and the order stays open if anything
 * is still expected.
 */
export const planPurchaseOrderCancellation = (
  items: PurchaseOrderLineProgress[],
  cancellations?: ReceiptLine[],
): CancellationPlan => {
  const remainingFor = (item: PurchaseOrderLineProgress) =>
    Math.max(
      0,
      item.quantity -
        item.receivedQuantity -
        (item.cancelledQuantity ?? 0),
    );

  if (cancellations === undefined) {
    const lines = items
      .map((item, index) => ({ index, quantity: remainingFor(item) }))
      .filter((line) => line.quantity > 0);
    if (lines.length === 0) {
      return {
        success: false,
        message: "There is nothing left to cancel on this order.",
      };
    }
    return { success: true, lines, status: "cancelled" };
  }

  if (cancellations.length === 0) {
    return { success: false, message: "Enter at least one quantity to cancel." };
  }

  const seen = new Set<number>();
  for (const entry of cancellations) {
    if (!Number.isInteger(entry.index) || entry.index < 0) {
      return { success: false, message: "Invalid order line." };
    }
    if (entry.index >= items.length) {
      return { success: false, message: "Invalid order line." };
    }
    if (seen.has(entry.index)) {
      return {
        success: false,
        message: "A line appears twice in the same cancellation.",
      };
    }
    seen.add(entry.index);

    const remaining = remainingFor(items[entry.index]);
    if (!Number.isInteger(entry.quantity) || entry.quantity < 1) {
      return {
        success: false,
        message: "Cancelled quantities must be whole numbers above zero.",
      };
    }
    if (entry.quantity > remaining) {
      return {
        success: false,
        message: `Only ${remaining} left to cancel on that line.`,
      };
    }
  }

  const remainingAfter = items.reduce((total, item, index) => {
    const entry = cancellations.find((line) => line.index === index);
    return total + remainingFor(item) - (entry?.quantity ?? 0);
  }, 0);
  const anyReceived = items.some((item) => item.receivedQuantity > 0);

  return {
    success: true,
    lines: cancellations.map((entry) => ({
      index: entry.index,
      quantity: entry.quantity,
    })),
    status:
      remainingAfter > 0
        ? anyReceived
          ? "partially_received"
          : "ordered"
        : "cancelled",
  };
};
