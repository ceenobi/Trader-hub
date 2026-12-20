import { Types, type ClientSession } from "mongoose";
import logger from "../config/logger.js";
import { planReversal } from "../libs/chargeback.js";
import { invoiceBalanceKobo, nextInvoiceStatus } from "../libs/invoice.js";
import { txOptions } from "../libs/transaction.js";
import customerModel from "../models/customer.model.js";
import invoiceModel from "../models/invoice.model.js";
import type { IPayment } from "../models/payment.model.js";

/**
 * Takes money back off the invoices a payment had paid.
 *
 * Shared by chargebacks (the customer's bank grabbed it) and refunds (the
 * trader sent it back), because both leave the same hole: the payment is no
 * longer money the business holds, so the invoice has to read open again.
 *
 * Uses the allocations recorded when the payment was applied, so an invoice
 * that never received part of this payment is left alone. A payment from before
 * allocations existed falls back to its own invoice.
 *
 * Callers run this inside the transaction that flips the payment/refund, so
 * the reopened bills and the payment record commit together. Cache invalidation
 * stays with the caller, after commit.
 */
export const reversePaymentAcrossInvoices = async ({
  payment,
  amountKobo,
  alreadyReversedKobo = 0,
  eventType,
  describe,
  now,
  session = null,
}: {
  payment: IPayment;
  amountKobo: number;
  /**
   * How much of this payment earlier refunds/disputes already took off the
   * invoices. A second partial refund must continue where the first stopped
   * instead of reopening the same invoice twice; the order is deterministic
   * (invoice the customer paid first, then the rest in allocation order).
   */
  alreadyReversedKobo?: number;
  eventType: "dispute" | "refund";
  describe: (amountKobo: number) => string;
  now: Date;
  session?: ClientSession | null;
}): Promise<{ reversedKobo: number; unallocatedKobo: number }> => {
  const paidInvoiceId = payment.invoiceId.toString();
  const allocations = payment.allocations?.length
    ? payment.allocations
    : [{ invoiceId: paidInvoiceId, amountKobo: payment.amountKobo }];

  const plan = (totalKobo: number) =>
    planReversal({ allocations, paidInvoiceId, amountKobo: totalKobo });
  const cumulative = plan(alreadyReversedKobo + amountKobo);
  const prior =
    alreadyReversedKobo > 0
      ? plan(alreadyReversedKobo)
      : { invoiceReversals: [], unallocatedKobo: 0 };
  const priorByInvoice = new Map<string, number>();
  for (const reversal of prior.invoiceReversals) {
    priorByInvoice.set(
      reversal.invoiceId,
      (priorByInvoice.get(reversal.invoiceId) ?? 0) + reversal.amountKobo,
    );
  }
  const invoiceReversals = cumulative.invoiceReversals
    .map((reversal) => ({
      invoiceId: reversal.invoiceId,
      amountKobo:
        reversal.amountKobo - (priorByInvoice.get(reversal.invoiceId) ?? 0),
    }))
    .filter((reversal) => reversal.amountKobo > 0);
  const unallocatedKobo = Math.max(
    0,
    cumulative.unallocatedKobo - prior.unallocatedKobo,
  );

  let reversedKobo = 0;
  let clampedKobo = 0;
  const creditReductions = new Map<string, number>();
  const addCreditReduction = (
    customerId: Types.ObjectId | string | undefined,
    amountKobo: number,
  ) => {
    if (!customerId || amountKobo <= 0) return;
    const key = customerId.toString();
    creditReductions.set(key, (creditReductions.get(key) ?? 0) + amountKobo);
  };

  for (const reversal of invoiceReversals) {
    if (!Types.ObjectId.isValid(reversal.invoiceId)) continue;

    const invoice = await invoiceModel
      .findOne({
        _id: reversal.invoiceId,
        tenantId: payment.tenantId,
      })
      .session(session ?? null);
    if (!invoice) continue;

    // A cancelled bill has no balance to reopen; leave it closed.
    if (invoice.status === "void" || invoice.status === "draft") {
      logger.warn(
        { invoiceId: reversal.invoiceId, paymentId: payment._id.toString() },
        "Money was taken back from an invoice that is not open",
      );
      continue;
    }

    // Part of the payment may have been moved to customer credit since it was
    // allocated (for example when a legacy carried balance was reconciled).
    // Only reopen what the bill still holds; the rest comes off credit.
    const appliedKobo = Math.min(invoice.amountPaidKobo, reversal.amountKobo);
    const shortfallKobo = reversal.amountKobo - appliedKobo;
    if (appliedKobo > 0) {
      invoice.amountPaidKobo -= appliedKobo;
      invoice.balanceKobo = invoiceBalanceKobo({
        totalKobo: invoice.totalKobo,
        amountPaidKobo: invoice.amountPaidKobo,
        carriedOutKobo: invoice.carriedOutKobo ?? 0,
      });
      invoice.status = nextInvoiceStatus({
        totalKobo: invoice.totalKobo,
        amountPaidKobo: invoice.amountPaidKobo,
        carriedOutKobo: invoice.carriedOutKobo ?? 0,
      });
      if (invoice.status !== "paid") invoice.paidAt = undefined;

      invoice.events.push({
        type: eventType,
        message: describe(appliedKobo),
        amountKobo: appliedKobo,
        createdAt: now,
      });
      await invoice.save(txOptions(session));
      reversedKobo += appliedKobo;
    }
    if (shortfallKobo > 0) {
      clampedKobo += shortfallKobo;
      addCreditReduction(
        invoice.customerId ?? payment.customerId,
        shortfallKobo,
      );
    }
  }

  // Money that went to customer credit never touched an invoice.
  if (unallocatedKobo > 0) {
    const invoice = await invoiceModel
      .findOne({ _id: payment.invoiceId, tenantId: payment.tenantId })
      .select("customerId")
      .session(session ?? null)
      .lean();
    addCreditReduction(
      invoice?.customerId ?? payment.customerId,
      unallocatedKobo,
    );
  }

  for (const [customerId, amountKobo] of creditReductions) {
    if (!Types.ObjectId.isValid(customerId)) continue;
    const customer = await customerModel
      .findOne({ _id: customerId, tenantId: payment.tenantId })
      .select("creditBalanceKobo")
      .session(session ?? null)
      .lean();
    const reduceBy = Math.min(customer?.creditBalanceKobo ?? 0, amountKobo);
    if (reduceBy > 0) {
      await customerModel.updateOne(
        { _id: customerId, tenantId: payment.tenantId },
        { $inc: { creditBalanceKobo: -reduceBy } },
        txOptions(session),
      );
    }
  }

  return { reversedKobo, unallocatedKobo: unallocatedKobo + clampedKobo };
};
