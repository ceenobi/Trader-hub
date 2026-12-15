/**
 * Chargeback rules for trader sales.
 *
 * Ownashop never holds customer money: invoice payments settle straight into
 * the trader's Paystack subaccount, so a chargeback debits the trader, not us.
 * What Ownashop owes the trader is the bookkeeping - reopen the invoice, tell
 * them clearly, and stop routing new online payments if the pattern repeats.
 *
 * The outcome below is deliberately read from the provider rather than guessed
 * from wording: Paystack flips `transaction.status` to `reversed` when the money
 * actually leaves the account, which is the only signal that matters here.
 */

import type { DisputeOutcome } from "../types/invoice.js";

/** Lost chargebacks older than this are forgotten when judging a trader. */
export const SUSPENSION_WINDOW_DAYS = 90;

/** Lost chargebacks inside the window that stop online payments. */
export const MAX_LOST_DISPUTES = 2;

/**
 * Paystack statuses seen on a dispute. `resolved` is the only one that moves
 * money; everything else is still in flight and must not touch an invoice.
 */
export const disputeOutcome = ({
  status,
  resolution,
  transactionStatus,
}: {
  status?: string | null;
  resolution?: string | null;
  transactionStatus?: string | null;
}): DisputeOutcome => {
  if (status !== "resolved") return "pending";

  // The provider says the charge was taken back: the trader lost, whatever
  // wording came with it.
  if (transactionStatus === "reversed") return "lost";

  // Accepting a chargeback (or letting it auto-accept) refunds the customer.
  if (resolution === "merchant-accepted" || resolution === "auto-accepted") {
    return "lost";
  }

  // A resolved dispute that is not reversed and was not accepted went our way.
  return "won";
};

export type InvoiceReversal = { invoiceId: string; amountKobo: number };

/**
 * Spreads a reversed payment back across the invoices it originally paid.
 *
 * The invoice the customer actually paid is reversed first, because that is the
 * one they can see and ask about; any remainder follows the original allocation
 * order. Money that never reached an invoice (customer credit) is returned
 * separately so the caller can take it off the credit balance.
 */
export const planReversal = ({
  allocations,
  paidInvoiceId,
  amountKobo,
}: {
  allocations: InvoiceReversal[];
  paidInvoiceId?: string;
  amountKobo: number;
}): {
  invoiceReversals: InvoiceReversal[];
  unallocatedKobo: number;
} => {
  let remaining = Math.max(0, amountKobo);
  const ordered = [...allocations].sort((left, right) => {
    if (left.invoiceId === paidInvoiceId) return -1;
    if (right.invoiceId === paidInvoiceId) return 1;
    return 0;
  });

  const invoiceReversals: InvoiceReversal[] = [];
  for (const allocation of ordered) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, allocation.amountKobo);
    if (take <= 0) continue;
    invoiceReversals.push({ invoiceId: allocation.invoiceId, amountKobo: take });
    remaining -= take;
  }

  return { invoiceReversals, unallocatedKobo: remaining };
};

/** Whether a trader's online payments should now be switched off. */
export const shouldSuspendOnlinePayments = ({
  lostInWindow,
  alreadySuspended,
}: {
  lostInWindow: number;
  alreadySuspended: boolean;
}): boolean => !alreadySuspended && lostInWindow >= MAX_LOST_DISPUTES;

/** The oldest resolved dispute still counted against a trader. */
export const suspensionWindowStart = (now: Date = new Date()): Date =>
  new Date(now.getTime() - SUSPENSION_WINDOW_DAYS * 24 * 60 * 60 * 1000);
