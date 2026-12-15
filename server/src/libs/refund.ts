import type { PaymentStatus } from "../types/invoice.js";

/**
 * Refund rules.
 *
 * Ownashop never holds customer money, so a refund is always something the
 * trader did outside the platform (their bank app, cash, or the Paystack
 * dashboard) and is recording here. The platform's only obligation is to keep
 * the books right: never refund more than came in, and reopen what was paid.
 */

/** Only money that actually arrived can be sent back. */
export const isRefundableStatus = (status: PaymentStatus): boolean =>
  status === "succeeded";

/** How much of this payment the trader can still send back. */
export const refundableKobo = ({
  amountKobo,
  refundedKobo,
}: {
  amountKobo: number;
  refundedKobo?: number | null;
}): number => Math.max(0, amountKobo - (refundedKobo ?? 0));
