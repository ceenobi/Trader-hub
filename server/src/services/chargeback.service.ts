import { Types, type ClientSession } from "mongoose";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import {
  SUSPENSION_WINDOW_DAYS,
  disputeOutcome,
  shouldSuspendOnlinePayments,
  suspensionWindowStart,
} from "../libs/chargeback.js";
import { bumpListGeneration } from "../libs/cache.js";
import { formatNairaFromKobo } from "../libs/payment-metrics.js";
import { runInTransaction, txOptions } from "../libs/transaction.js";
import authUserModel from "../models/auth-user.model.js";
import invoiceModel from "../models/invoice.model.js";
import paymentModel, { type IPayment } from "../models/payment.model.js";
import tenantModel from "../models/tenant.model.js";
import type { PaymentDispute } from "../types/invoice.js";
import type { ProviderPaymentEvent } from "../types/subscription.js";
import type { WebhookProcessorResult } from "../types/webhook.js";
import { normalizedEventName } from "../libs/webhook-outcome.js";
import { EmailService } from "./email.service.js";
import { createNotification } from "./notification-feed.service.js";
import { reversePaymentAcrossInvoices } from "./payment-reversal.service.js";
import { recordAudit } from "./audit.service.js";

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
    .select("number storeId")
    .lean();
  const number = invoice?.number ?? "your invoice";
  const amount = formatNairaFromKobo(availableKobo(dispute));

  await createNotification({
    tenantId: payment.tenantId,
    ...(invoice?.storeId && { storeId: invoice.storeId.toString() }),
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
      tenantId: payment.tenantId.toString(),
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
    .select("number storeId")
    .lean();
  const number = invoice?.number ?? "your invoice";
  const amount = formatNairaFromKobo(availableKobo(dispute));

  await createNotification({
    tenantId: payment.tenantId,
    ...(invoice?.storeId && { storeId: invoice.storeId.toString() }),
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
      tenantId: payment.tenantId.toString(),
    });
  } catch (error) {
    logger.error(
      { err: error, disputeId: dispute.disputeId },
      "Chargeback email could not be queued",
    );
  }
};

/**
 * Applies one dispute webhook. Safe to call for every delivery: replays and
 * duplicates cannot reverse a payment twice.
 */
export const processChargebackEvent = async (
  event: ProviderPaymentEvent,
): Promise<WebhookProcessorResult> => {
  const base = {
    processor: "chargeback" as const,
    eventType: normalizedEventName(event.type),
    ...("reference" in event && event.reference
      ? { reference: event.reference }
      : {}),
  };
  if (event.type !== "dispute.updated") {
    return { ...base, outcome: "ignored" };
  }

  const payment = await paymentModel.findOne({
    reference: event.reference,
    provider: "paystack",
  });
  // Not a trader invoice (an Ownashop subscription, or a reference we never
  // issued). Our own chargebacks are handled by the subscription flow.
  if (!payment) return { ...base, outcome: "ignored" };
  const tenantId = payment.tenantId.toString();

  const outcome = disputeOutcome({
    status: event.status,
    resolution: event.resolution,
    transactionStatus: event.transactionStatus,
  });

  // A lost dispute is final. A replayed create/remind must never walk it back
  // and reopen the reversal.
  if (payment.dispute?.outcome === "lost") {
    return { ...base, outcome: "duplicate", tenantId };
  }

  // Same idea for a decided-but-won dispute receiving stale reminders.
  if (outcome === "pending" && payment.dispute?.outcome === "won") {
    return { ...base, outcome: "duplicate", tenantId };
  }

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
    // Atomic hand-off: the payment flip, invoice reversals and trader
    // counters commit together. Only one delivery can flip the dispute.
    const applied = await runInTransaction(async (session) => {
      const claimed = await paymentModel.findOneAndUpdate(
        { _id: payment._id, "dispute.outcome": { $ne: "lost" } },
        { $set: { dispute, status: "reversed" } },
        { ...txOptions(session), returnDocument: "after" },
      );
      if (!claimed) return null;

      await reversePaymentAcrossInvoices({
        payment: claimed,
        amountKobo: availableKobo(dispute),
        alreadyReversedKobo: claimed.refundedKobo ?? 0,
        eventType: "dispute",
        describe: (amount) =>
          `Chargeback: ${formatNairaFromKobo(amount)} taken back by the customer's bank`,
        now,
        session,
      });
      const loss = await applyLossToTenant(claimed, now, session);
      return { payment: claimed, loss };
    });
    if (!applied) return { ...base, outcome: "duplicate", tenantId };

    // Invoice totals feed the product and report views.
    await bumpListGeneration("products");
    const reversedInvoice = await invoiceModel
      .findById(applied.payment.invoiceId)
      .select("storeId")
      .lean();
    await recordAudit({
      tenantId: applied.payment.tenantId.toString(),
      ...(reversedInvoice?.storeId && {
        storeId: reversedInvoice.storeId.toString(),
      }),
      actorRole: "system",
      action: "payment_reversed",
      targetType: "payment",
      targetId: applied.payment._id.toString(),
      summary: `Chargeback lost: ${formatNairaFromKobo(availableKobo(dispute))} taken back by the customer's bank`,
      metadata: {
        amountKobo: availableKobo(dispute),
        disputeId: dispute.disputeId ?? null,
        outcome: "lost",
      },
    });
    if (applied.loss.suspend) {
      const reason = `${applied.loss.lostInWindow} lost chargebacks in ${SUSPENSION_WINDOW_DAYS} days`;
      await createNotification({
        tenantId: applied.payment.tenantId,
        audience: "owner",
        type: "payments_suspended",
        title: "Online payments paused",
        message: `${reason}. Bank transfer still works on your invoices.`,
        href: "/dashboard/settings/payment-methods",
        dedupeKey: `payments_suspended:${now.toISOString().slice(0, 10)}`,
      });
    }
    await announceResolved(
      applied.payment,
      dispute,
      "lost",
      applied.loss.suspend,
    );
    return { ...base, outcome: "applied", tenantId };
  }

  // A stale pending/won update must never walk a lost dispute back.
  const updated = await paymentModel.updateOne(
    { _id: payment._id, "dispute.outcome": { $ne: "lost" } },
    { $set: { dispute } },
  );
  if (updated.matchedCount === 0) {
    return { ...base, outcome: "duplicate", tenantId };
  }

  if (outcome === "won") {
    await announceResolved(payment, dispute, "won", false);
    return { ...base, outcome: "applied", tenantId };
  }

  // Opened, and the first reminder only. Paystack reminds every four hours;
  // anything more would train the trader to ignore us.
  if (event.stage === "opened") {
    await announceOpened(payment, dispute, event.dueAt);
  } else if (event.stage === "reminded" && !previous?.remindedAt) {
    await announceOpened(payment, dispute, event.dueAt);
  }
  return { ...base, outcome: "applied", tenantId };
};

/**
 * Counts the loss against the trader and pauses online payments when they keep
 * losing disputes. Runs inside the lost-chargeback transaction; the owner
 * notification and email are sent by the caller after the commit. Bank transfer
 * on their invoices is never turned off.
 */
const applyLossToTenant = async (
  payment: IPayment,
  now: Date,
  session?: ClientSession | null,
): Promise<{ suspend: boolean; lostInWindow: number }> => {
  const tenant = await tenantModel
    .findById(payment.tenantId)
    .select("paymentsSuspendedAt")
    .session(session ?? null)
    .lean();
  const alreadySuspended = Boolean(tenant?.paymentsSuspendedAt);

  const lostInWindow = await paymentModel
    .countDocuments({
      tenantId: payment.tenantId,
      "dispute.outcome": "lost",
      "dispute.resolvedAt": { $gte: suspensionWindowStart(now) },
    })
    .session(session ?? null);

  const suspend = shouldSuspendOnlinePayments({ lostInWindow, alreadySuspended });

  await tenantModel.updateOne(
    { _id: payment.tenantId },
    { $inc: { lostChargebackCount: 1 } },
    txOptions(session),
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
      txOptions(session),
    );
  }

  return { suspend, lostInWindow };
};
