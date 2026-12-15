import { Types } from "mongoose";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import {
  SUSPENSION_WINDOW_DAYS,
  disputeOutcome,
  planReversal,
  shouldSuspendOnlinePayments,
  suspensionWindowStart,
} from "../libs/chargeback.js";
import { bumpListGeneration } from "../libs/cache.js";
import { nextInvoiceStatus } from "../libs/invoice.js";
import { formatNairaFromKobo } from "../libs/payment-metrics.js";
import authUserModel from "../models/auth-user.model.js";
import customerModel from "../models/customer.model.js";
import invoiceModel from "../models/invoice.model.js";
import paymentModel, { type IPayment } from "../models/payment.model.js";
import tenantModel from "../models/tenant.model.js";
import type { PaymentDispute } from "../types/invoice.js";
import type { ProviderPaymentEvent } from "../types/subscription.js";
import { EmailService } from "./email.service.js";
import { createNotification } from "./notification-feed.service.js";

/**
 * Chargebacks on trader sales.
 *
 * The trader is the merchant of record for their own invoices, so a dispute is
 * their money and their evidence to submit. Ownashop's job is narrower and
 * strictly bookkeeping:
 *   1. record the dispute against the payment,
 *   2. tell the trader immediately, with the bank's deadline,
 *   3. when it is lost, reopen the invoice the payment paid,
 *   4. when losses repeat, stop routing new online payments to them.
 *
 * Nothing here moves money. Paystack already debits the trader's subaccount.
 */

const paymentHref = (paymentId: string): string =>
  `/dashboard/payments/${paymentId}`;

const paymentUrl = (paymentId: string): string =>
  `${env.CLIENT_URL}/dashboard/payments/${paymentId}`;

const availableKobo = (dispute: PaymentDispute): number =>
  dispute.refundAmountKobo ?? dispute.amountKobo;

const ownerEmailFor = async (
  tenantId: Types.ObjectId,
): Promise<string | undefined> => {
  const tenant = await tenantModel.findById(tenantId).select("owner").lean();
  if (!tenant?.owner) return undefined;
  const owner = await authUserModel
    .findById(tenant.owner)
    .select("email")
    .lean();
  return owner?.email;
};

const announceOpened = async (
  payment: IPayment,
  dispute: PaymentDispute,
  dueAt?: Date,
): Promise<void> => {
  const invoice = await invoiceModel
    .findById(payment.invoiceId)
    .select("number")
    .lean();
  const number = invoice?.number ?? "your invoice";
  const amount = formatNairaFromKobo(availableKobo(dispute));

  await createNotification({
    tenantId: payment.tenantId,
    type: "chargeback_opened",
    title: `${amount} payment disputed`,
    message: `${number} · the customer's bank is reviewing it`,
    href: paymentHref(payment._id.toString()),
    dedupeKey: `chargeback_opened:${dispute.disputeId}`,
  });

  const email = await ownerEmailFor(payment.tenantId);
  if (!email) return;

  try {
    await EmailService.sendChargebackOpenedEmail({
      to: email,
      invoiceNumber: number,
      amountKobo: availableKobo(dispute),
      dueDate: dueAt ?? null,
      link: paymentUrl(payment._id.toString()),
    });
  } catch (error) {
    logger.error(
      { err: error, disputeId: dispute.disputeId },
      "Chargeback email could not be queued",
    );
  }
};

const announceResolved = async (
  payment: IPayment,
  dispute: PaymentDispute,
  outcome: "won" | "lost",
  suspended: boolean,
): Promise<void> => {
  const invoice = await invoiceModel
    .findById(payment.invoiceId)
    .select("number")
    .lean();
  const number = invoice?.number ?? "your invoice";
  const amount = formatNairaFromKobo(availableKobo(dispute));

  await createNotification({
    tenantId: payment.tenantId,
    type: outcome === "won" ? "chargeback_won" : "chargeback_lost",
    title:
      outcome === "won"
        ? `Chargeback won: ${amount} stays with you`
        : `Chargeback lost: ${amount} returned to the customer`,
    message:
      outcome === "won"
        ? number
        : `${number} is open for payment again`,
    href: paymentHref(payment._id.toString()),
    dedupeKey: `chargeback_${outcome}:${dispute.disputeId}`,
  });

  const email = await ownerEmailFor(payment.tenantId);
  if (!email) return;

  try {
    await EmailService.sendChargebackResolvedEmail({
      to: email,
      invoiceNumber: number,
      amountKobo: availableKobo(dispute),
      outcome,
      suspended,
      link: paymentUrl(payment._id.toString()),
    });
  } catch (error) {
    logger.error(
      { err: error, disputeId: dispute.disputeId },
      "Chargeback email could not be queued",
    );
  }
};

/**
 * Reopens the invoices a reversed payment had paid.
 *
 * Uses the recorded allocations, so an invoice that never received part of this
 * payment is left alone. A payment recorded before allocations existed falls
 * back to its own invoice.
 */
const reopenInvoices = async (
  payment: IPayment,
  dispute: PaymentDispute,
  now: Date,
): Promise<void> => {
  const amountToReverse = availableKobo(dispute);
  const paidInvoiceId = payment.invoiceId.toString();
  const allocations = payment.allocations?.length
    ? payment.allocations
    : [{ invoiceId: paidInvoiceId, amountKobo: payment.amountKobo }];

  const { invoiceReversals, unallocatedKobo } = planReversal({
    allocations,
    paidInvoiceId,
    amountKobo: amountToReverse,
  });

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
        { invoiceId: reversal.invoiceId, disputeId: dispute.disputeId },
        "Chargeback hit an invoice that is not open",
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
      type: "dispute",
      message: `Chargeback: ${formatNairaFromKobo(reversal.amountKobo)} taken back by the customer's bank`,
      amountKobo: reversal.amountKobo,
      createdAt: now,
    });
    await invoice.save();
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
};

/**
 * Applies one dispute webhook. Safe to call for every delivery: replays and
 * duplicates cannot reverse a payment twice.
 */
export const processChargebackEvent = async (
  event: ProviderPaymentEvent,
): Promise<void> => {
  if (event.type !== "dispute.updated") return;

  const payment = await paymentModel.findOne({
    reference: event.reference,
    provider: "paystack",
  });
  // Not a trader invoice (an Ownashop subscription, or a reference we never
  // issued). Our own chargebacks are handled by the subscription flow.
  if (!payment) return;

  const outcome = disputeOutcome({
    status: event.status,
    resolution: event.resolution,
    transactionStatus: event.transactionStatus,
  });

  // A lost dispute is final. A replayed create/remind must never walk it back
  // and reopen the reversal.
  if (payment.dispute?.outcome === "lost") return;

  // Same idea for a decided-but-won dispute receiving stale reminders.
  if (outcome === "pending" && payment.dispute?.outcome === "won") return;

  const now = new Date();
  const previous = payment.dispute;
  const dispute: PaymentDispute = {
    disputeId: event.disputeId,
    status: event.status,
    resolution: event.resolution,
    outcome,
    reason: event.reason ?? previous?.reason,
    amountKobo:
      event.amountKobo > 0 ? event.amountKobo : payment.amountKobo,
    refundAmountKobo: event.refundAmountKobo ?? previous?.refundAmountKobo,
    openedAt: previous?.openedAt ?? event.openedAt ?? now,
    remindedAt:
      outcome === "pending" && event.stage === "reminded"
        ? now
        : previous?.remindedAt,
    resolvedAt: outcome === "pending" ? previous?.resolvedAt : now,
  };

  if (outcome === "lost") {
    // Atomic hand-off: only the delivery that flips the dispute to lost may
    // reverse the invoice, even if Paystack sends the same event twice.
    const claimed = await paymentModel.findOneAndUpdate(
      { _id: payment._id, "dispute.outcome": { $ne: "lost" } },
      { $set: { dispute, status: "reversed" } },
      { returnDocument: "after" },
    );
    if (!claimed) return;

    await reopenInvoices(claimed, dispute, now);
    await applyLossToTenant(claimed, dispute, now);
    return;
  }

  await paymentModel.updateOne(
    { _id: payment._id },
    { $set: { dispute } },
  );

  if (outcome === "won") {
    await announceResolved(payment, dispute, "won", false);
    return;
  }

  // Opened, and the first reminder only. Paystack reminds every four hours;
  // anything more would train the trader to ignore us.
  if (event.stage === "opened") {
    await announceOpened(payment, dispute, event.dueAt);
  } else if (event.stage === "reminded" && !previous?.remindedAt) {
    await announceOpened(payment, dispute, event.dueAt);
  }
};

/**
 * Counts the loss against the trader and pauses online payments when they keep
 * losing disputes. Bank transfer on their invoices is never turned off.
 */
const applyLossToTenant = async (
  payment: IPayment,
  dispute: PaymentDispute,
  now: Date,
): Promise<void> => {
  const tenant = await tenantModel
    .findById(payment.tenantId)
    .select("paymentsSuspendedAt")
    .lean();
  const alreadySuspended = Boolean(tenant?.paymentsSuspendedAt);

  const lostInWindow = await paymentModel.countDocuments({
    tenantId: payment.tenantId,
    "dispute.outcome": "lost",
    "dispute.resolvedAt": { $gte: suspensionWindowStart(now) },
  });

  const suspend = shouldSuspendOnlinePayments({ lostInWindow, alreadySuspended });

  await tenantModel.updateOne(
    { _id: payment.tenantId },
    { $inc: { lostChargebackCount: 1 } },
  );

  if (suspend) {
    const reason = `${lostInWindow} lost chargebacks in ${SUSPENSION_WINDOW_DAYS} days`;
    await tenantModel.updateOne(
      { _id: payment.tenantId },
      {
        $set: {
          paymentsSuspendedAt: now,
          paymentsSuspendedReason: reason,
        },
      },
    );
    await createNotification({
      tenantId: payment.tenantId,
      audience: "owner",
      type: "payments_suspended",
      title: "Online payments paused",
      message: `${reason}. Bank transfer still works on your invoices.`,
      href: "/dashboard/settings/payment-methods",
      dedupeKey: `payments_suspended:${now.toISOString().slice(0, 10)}`,
    });
  }

  await announceResolved(payment, dispute, "lost", suspend);
};
