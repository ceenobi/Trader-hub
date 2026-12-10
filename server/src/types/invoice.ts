export const INVOICE_STATUSES = [
  "draft",
  "sent",
  "partial",
  "paid",
  "void",
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PAYMENT_STATUSES = ["pending", "succeeded", "failed"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ["paystack", "cash", "manual"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

// Only these statuses can receive money.
export const PAYABLE_INVOICE_STATUSES: InvoiceStatus[] = [
  "sent",
  "partial",
];
