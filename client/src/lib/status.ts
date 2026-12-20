import type {
  InvoiceStatus,
  PaymentStatus,
  ProductStockStatus,
  PurchaseOrderStatus,
  StockTransferCarrier,
  StockTransferEventType,
  StockTransferStatus,
} from "@/types";

/**
 * Shared status styling for stock health and stock transfers.
 * The colour pairs come from the tokens documented in DESIGN.md so every
 * screen reports the same state with the same colour.
 */

export const STOCK_TONE_CLASSES: Record<ProductStockStatus, string> = {
  healthy: "bg-status-healthy-bg text-status-healthy",
  low: "bg-status-low-bg text-status-low",
  out: "bg-status-out-bg text-status-out",
};

export const STOCK_TONE_TEXT: Record<ProductStockStatus, string> = {
  healthy: "text-status-healthy",
  low: "text-status-low",
  out: "text-status-out",
};

export const STOCK_TONE_PANEL: Record<ProductStockStatus, string> = {
  healthy: "bg-status-healthy-bg",
  low: "bg-status-low-bg",
  out: "bg-status-out-bg",
};

export const STOCK_TONE_BAR: Record<ProductStockStatus, string> = {
  healthy: "bg-status-healthy",
  low: "bg-status-low",
  out: "bg-status-out",
};

export const STOCK_STATUS_LABELS: Record<ProductStockStatus, string> = {
  healthy: "Stock is healthy",
  low: "Running low",
  out: "Out of stock",
};

export const TRANSFER_STATUS_LABELS: Record<StockTransferStatus, string> = {
  requested: "Requested",
  in_transit: "On the way",
  received: "Received",
  cancelled: "Cancelled",
};

export const TRANSFER_STATUS_CLASSES: Record<StockTransferStatus, string> = {
  requested: "bg-surface-subtle text-softGray",
  in_transit: "bg-status-low-bg text-status-low",
  received: "bg-status-healthy-bg text-status-healthy",
  cancelled: "bg-surface-subtle text-softGray",
};

export const TRANSFER_EVENT_LABELS: Record<StockTransferEventType, string> = {
  requested: "Transfer requested",
  dispatched: "Sent on the way",
  received: "Received at destination",
  cancelled: "Transfer cancelled",
};

export const TRANSFER_CARRIER_LABELS: Record<StockTransferCarrier, string> = {
  own_staff: "Own staff",
  dispatch_rider: "Dispatch rider",
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  sent: "Awaiting payment",
  partial: "Part paid",
  paid: "Paid",
  carried: "Carried forward",
  void: "Cancelled",
};

export const INVOICE_STATUS_CLASSES: Record<InvoiceStatus, string> = {
  draft: "bg-surface-subtle text-softGray",
  sent: "bg-status-low-bg text-status-low",
  partial: "bg-surface-warm text-warm-ink",
  paid: "bg-status-healthy-bg text-status-healthy",
  carried: "bg-surface-subtle text-softGray",
  void: "bg-surface-subtle text-softGray",
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  succeeded: "Succeeded",
  pending: "Pending",
  failed: "Failed",
  reversed: "Reversed",
};

export const PAYMENT_STATUS_CLASSES: Record<PaymentStatus, string> = {
  succeeded: "bg-status-healthy-bg text-status-healthy",
  pending: "bg-status-low-bg text-status-low",
  failed: "bg-status-out-bg text-status-out",
  reversed: "bg-status-out-bg text-status-out",
};

export const PURCHASE_ORDER_STATUS_LABELS: Record<
  PurchaseOrderStatus,
  string
> = {
  draft: "Draft",
  ordered: "Ordered",
  partially_received: "Part received",
  received: "Received",
  cancelled: "Cancelled",
};

export const PURCHASE_ORDER_STATUS_CLASSES: Record<
  PurchaseOrderStatus,
  string
> = {
  draft: "bg-surface-subtle text-softGray",
  ordered: "bg-status-low-bg text-status-low",
  partially_received: "bg-surface-warm text-warm-ink",
  received: "bg-status-healthy-bg text-status-healthy",
  cancelled: "bg-surface-subtle text-softGray",
};
