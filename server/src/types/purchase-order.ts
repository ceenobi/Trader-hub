export const PURCHASE_ORDER_STATUSES = [
  "draft",
  "ordered",
  "partially_received",
  "received",
  "cancelled",
] as const;

export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

/** Statuses that still expect goods to arrive. */
export const OPEN_PURCHASE_ORDER_STATUSES: PurchaseOrderStatus[] = [
  "draft",
  "ordered",
  "partially_received",
];

export const SUPPLIER_STATUS_FILTERS = ["all", "active", "inactive"] as const;
export type SupplierStatusFilter = (typeof SUPPLIER_STATUS_FILTERS)[number];

export const MAX_PURCHASE_ORDER_LINES = 100;
export const MAX_PURCHASE_ORDER_QUANTITY = 1_000_000;
