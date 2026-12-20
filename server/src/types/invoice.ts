export const INVOICE_STATUSES = [
  "draft",
  "sent",
  "partial",
  "paid",
  // The remaining balance was moved onto a newer bill; nothing is owed here.
  "carried",
  "void",
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "pending",
  "succeeded",
  "failed",
  // The customer's bank took a succeeded payment back.
  "reversed",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ["paystack", "cash", "manual"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const DISPUTE_OUTCOMES = ["pending", "won", "lost"] as const;
export type DisputeOutcome = (typeof DISPUTE_OUTCOMES)[number];

/**
 * How the trader sent money back. `paystack` means they used the Paystack
 * dashboard; Ownashop records it rather than triggering it, because the refund
 * leaves the trader's own settlement balance.
 */
export const REFUND_METHODS = ["bank-transfer", "cash", "paystack"] as const;
export type RefundMethod = (typeof REFUND_METHODS)[number];

/** One refund against a payment. Refunds are additive: a payment can have many. */
export interface PaymentRefund {
  amountKobo: number;
  method: RefundMethod;
  note?: string;
  recordedBy?: string;
  createdAt: Date;
}

/** A chargeback filed by a customer against one of the trader's payments. */
export interface PaymentDispute {
  disputeId: string;
  /** Raw provider status, kept for support: awaiting-merchant-feedback, etc. */
  status: string;
  resolution?: string;
  outcome: DisputeOutcome;
  reason?: string;
  /** What the customer disputed. */
  amountKobo: number;
  /** What the provider says is being refunded, when it says. */
  refundAmountKobo?: number;
  openedAt: Date;
  remindedAt?: Date;
  resolvedAt?: Date;
}

/**
 * Which invoices a payment actually paid. Recorded so a chargeback can be
 * reversed against the same invoices instead of guessing.
 */
export interface PaymentAllocation {
  invoiceId: string;
  amountKobo: number;
}

// Only these statuses can receive money.
export const PAYABLE_INVOICE_STATUSES: InvoiceStatus[] = [
  "sent",
  "partial",
];
