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

export type RestockReason =
  | "out_of_stock"
  | "below_threshold"
  | "run_out_before_lead_time";

/** One location that needs stock, with a suggested order quantity. */
export type RestockSuggestion = {
  productId: string;
  productName: string;
  sellingUnit: string;
  storeId: string;
  location: string;
  quantity: number;
  threshold: number;
  leadTimeDays: number;
  daysOfStockLeft: number | null;
  perDay: number;
  basis: "velocity" | "no_sales" | "too_few_sales";
  reason: RestockReason;
  /** Units still expected from open (ordered / part-received) purchase orders. */
  incomingQuantity: number;
  suggestedQuantity: number;
  unitCostKobo: number;
  lastSupplier?: { supplierId: string; name: string };
};
