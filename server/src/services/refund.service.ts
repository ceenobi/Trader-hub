import { Types } from "mongoose";
import logger from "../config/logger.js";
import { formatNairaFromKobo } from "../libs/payment-metrics.js";
import { isRefundableStatus, refundableKobo } from "../libs/refund.js";
import type { z } from "zod";
import type { recordRefundSchema } from "../libs/validations.js";
import invoiceModel from "../models/invoice.model.js";
import paymentModel from "../models/payment.model.js";
import { reversePaymentAcrossInvoices } from "./payment-reversal.service.js";
import { recordAudit } from "./audit.service.js";

type ServiceError = { success: false; status: number; message: string };

/**
 * Records a refund the trader already made.
 *
 * The amount is claimed atomically against `refundedKobo`, so two taps (or two
 * tabs) can never refund more than the payment collected. The invoices that
 * payment paid are reopened afterwards, the same way a lost chargeback does it.
 */
export const recordPaymentRefundService = async (
  tenantId: string,
  userId: string,
  paymentId: string,
  input: z.infer<typeof recordRefundSchema>,
): Promise<
  | {
      success: true;
      message: string;
      refundedKobo: number;
      refundableKobo: number;
      invoice: {
        _id: string;
        number: string;
        status: string;
        balanceKobo: number;
      } | null;
    }
  | ServiceError
> => {
  if (!Types.ObjectId.isValid(paymentId)) {
    return { success: false, status: 400, message: "Invalid payment." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const payment = await paymentModel.findOne({
    _id: new Types.ObjectId(paymentId),
    tenantId: tenantObjectId,
  });
  if (!payment) {
    return { success: false, status: 404, message: "Payment not found." };
  }

  if (payment.status === "reversed") {
    return {
      success: false,
      status: 409,
      message:
        "The customer's bank already took this payment back, so there is nothing to refund.",
    };
  }
  if (!isRefundableStatus(payment.status)) {
    return {
      success: false,
      status: 409,
      message: "Only a payment you have received can be refunded.",
    };
  }

  const remaining = refundableKobo({
    amountKobo: payment.amountKobo,
    refundedKobo: payment.refundedKobo,
  });
  if (input.amountKobo > remaining) {
    return {
      success: false,
      status: 409,
      message:
        remaining === 0
          ? "This payment has already been fully refunded."
          : `You can refund up to ${formatNairaFromKobo(remaining)} on this payment.`,
    };
  }

  const now = new Date();
  // Atomic claim: the guard lives in the filter, not in this process.
  const updated = await paymentModel.findOneAndUpdate(
    {
      _id: payment._id,
      tenantId: tenantObjectId,
      status: "succeeded",
      $expr: {
        $lte: [
          { $add: [{ $ifNull: ["$refundedKobo", 0] }, input.amountKobo] },
          "$amountKobo",
        ],
      },
    },
    {
      $inc: { refundedKobo: input.amountKobo },
      $push: {
        refunds: {
          amountKobo: input.amountKobo,
          method: input.method,
          ...(input.note && { note: input.note }),
          recordedBy: userId,
          createdAt: now,
        },
      },
    },
    { returnDocument: "after" },
  );

  if (!updated) {
    return {
      success: false,
      status: 409,
      message:
        "That is more than is left to refund on this payment. Refresh and try again.",
    };
  }

  await reversePaymentAcrossInvoices({
    payment: updated,
    amountKobo: input.amountKobo,
    eventType: "refund",
    describe: (amount) =>
      `Refund: ${formatNairaFromKobo(amount)} sent back to the customer`,
    now,
  });

  const invoice = await invoiceModel
    .findOne({ _id: updated.invoiceId, tenantId: tenantObjectId })
    .select("number status balanceKobo")
    .lean();

  logger.info(
    {
      paymentId: updated._id.toString(),
      tenantId,
      amountKobo: input.amountKobo,
      method: input.method,
    },
    "Refund recorded",
  );

  await recordAudit({
    tenantId,
    actorId: userId,
    action: "refund_recorded",
    targetType: "payment",
    targetId: updated._id.toString(),
    summary: invoice
      ? `Refunded ${formatNairaFromKobo(input.amountKobo)} on invoice ${invoice.number}`
      : `Refunded ${formatNairaFromKobo(input.amountKobo)} to the customer`,
    metadata: {
      amountKobo: input.amountKobo,
      method: input.method,
      refundedTotalKobo: updated.refundedKobo,
    },
  });

  return {
    success: true,
    message: "Refund recorded.",
    refundedKobo: updated.refundedKobo,
    refundableKobo: refundableKobo({
      amountKobo: updated.amountKobo,
      refundedKobo: updated.refundedKobo,
    }),
    invoice: invoice
      ? {
          _id: updated.invoiceId.toString(),
          number: invoice.number,
          status: invoice.status,
          balanceKobo: invoice.balanceKobo,
        }
      : null,
  };
};
