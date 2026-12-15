import { Types } from "mongoose";
import logger from "../config/logger.js";
import { planReversal } from "../libs/chargeback.js";
import { bumpListGeneration } from "../libs/cache.js";
import { nextInvoiceStatus } from "../libs/invoice.js";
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
 */
export const reversePaymentAcrossInvoices = async ({
  payment,
  amountKobo,
  eventType,
  describe,
  now,
}: {
  payment: IPayment;
  amountKobo: number;
  eventType: "dispute" | "refund";
  describe: (amountKobo: number) => string;
  now: Date;
}): Promise<{ reversedKobo: number; unallocatedKobo: number }> => {
  const paidInvoiceId = payment.invoiceId.toString();
  const allocations = payment.allocations?.length
    ? payment.allocations
    : [{ invoiceId: paidInvoiceId, amountKobo: payment.amountKobo }];

  const { invoiceReversals, unallocatedKobo } = planReversal({
    allocations,
    paidInvoiceId,
    amountKobo,
  });

  let reversedKobo = 0;

  for (const reversal of invoiceReversals) {
    if (!Types.ObjectId.isValid(reversal.invoiceId)) continue;

    const invoice = await invoiceModel.findOne({
      _id: reversal.invoiceId,
      tenantId: payment.tenantId,
    });
    if (!invoice) continue;

    // A cancelled bill has no balance to reopen; leave it closed.
    if (invoice.status === "void" || invoice.status === "draft") {
      logger.warn(
        { invoiceId: reversal.invoiceId, paymentId: payment._id.toString() },
        "Money was taken back from an invoice that is not open",
      );
      continue;
    }

    invoice.amountPaidKobo = Math.max(
      0,
      invoice.amountPaidKobo - reversal.amountKobo,
    );
    invoice.balanceKobo = Math.max(
      0,
      invoice.totalKobo - invoice.amountPaidKobo,
    );
    invoice.status = nextInvoiceStatus(
      invoice.totalKobo,
      invoice.amountPaidKobo,
    );
    if (invoice.status !== "paid") invoice.paidAt = undefined;

    invoice.events.push({
      type: eventType,
      message: describe(reversal.amountKobo),
      amountKobo: reversal.amountKobo,
      createdAt: now,
    });
    await invoice.save();
    reversedKobo += reversal.amountKobo;
  }

  // Money that went to customer credit never touched an invoice.
  if (unallocatedKobo > 0) {
    const invoice = await invoiceModel
      .findById(payment.invoiceId)
      .select("customerId")
      .lean();
    if (invoice?.customerId) {
      const customer = await customerModel
        .findOne({ _id: invoice.customerId, tenantId: payment.tenantId })
        .select("creditBalanceKobo")
        .lean();
      const reduceBy = Math.min(
        customer?.creditBalanceKobo ?? 0,
        unallocatedKobo,
      );
      if (reduceBy > 0) {
        await customerModel.updateOne(
          { _id: invoice.customerId, tenantId: payment.tenantId },
          { $inc: { creditBalanceKobo: -reduceBy } },
        );
      }
    }
  }

  // Invoice totals feed the product and report views.
  await bumpListGeneration("products");

  return { reversedKobo, unallocatedKobo };
};
