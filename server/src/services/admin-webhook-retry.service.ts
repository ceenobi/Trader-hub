import { Types } from "mongoose";
import paymentModel from "../models/payment.model.js";
import subscriptionPaymentModel from "../models/subscription-payment.model.js";
import { WebhookEvent } from "../models/webhook-event.model.js";
import type { AdminSupportResult } from "../types/admin-support.js";
import { recordAudit } from "./audit.service.js";
import { processInvoicePaymentEvent } from "./invoice-payment.service.js";
import { paystackProvider } from "./paystack.provider.js";
import { processProviderPaymentEvent } from "./subscription.service.js";
import {
  normalizeRequiredControlReason,
  SUSPENSION_REASON_MESSAGE,
  type SuspensionActor,
} from "./tenant-suspension.service.js";

const auditActorFields = (actor: SuspensionActor) => ({
  ...(actor.ip && { ip: actor.ip }),
  ...(actor.userAgent && { userAgent: actor.userAgent }),
});

/**
 * Locally replays a failed `charge.success` delivery from the pending local
 * payment record it references.
 *
 * Raw webhook payloads are intentionally never stored, so a replay cannot
 * reconstruct provider-only fields (and must never call Paystack). The signed
 * delivery row tells us the provider confirmed a payment for that reference;
 * the local checkout row supplies the expected amount and currency, and the
 * existing idempotent processors apply it exactly once in `localOnly` mode
 * (no workflow cancellation, analytics, notifications, receipt email or
 * processor audit row). Mismatches and non-payment event types stay manual
 * provider-dashboard work.
 */
export const retryWebhookEventService = async ({
  eventId,
  reason,
  actor,
}: {
  eventId: string;
  reason: string;
  actor: SuspensionActor;
}): Promise<AdminSupportResult> => {
  const trimmed = normalizeRequiredControlReason(reason);
  if (!trimmed) {
    return { success: false, status: 400, message: SUSPENSION_REASON_MESSAGE };
  }
  if (!Types.ObjectId.isValid(eventId)) {
    return { success: false, status: 404, message: "Webhook event not found." };
  }

  const event = await WebhookEvent.findById(eventId)
    .select("provider eventType reference tenantId outcome createdAt")
    .lean();
  if (!event) {
    return { success: false, status: 404, message: "Webhook event not found." };
  }
  if (event.outcome !== "error") {
    return {
      success: false,
      status: 409,
      message: "Only failed webhook deliveries can be retried.",
    };
  }
  if (event.eventType !== "charge.success") {
    return {
      success: false,
      status: 409,
      message:
        "This event cannot be replayed from local records. Use the provider dashboard if a replay is needed.",
    };
  }
  if (!event.reference) {
    return {
      success: false,
      status: 409,
      message: "This delivery has no payment reference to reconcile.",
    };
  }

  const eventTenantId = event.tenantId ? event.tenantId.toString() : null;
  // The stored delivery timestamp is the verified provider confirmation time;
  // reuse it instead of `now` so replays apply the same paidAt.
  const paidAt = event.createdAt;

  // Only a still-pending local checkout needs replay. Subscription checkouts
  // are preferred over invoice payments when both exist; an already-processed
  // record is reported as a no-op below.
  const subscriptionPayment = await subscriptionPaymentModel
    .findOne({
      reference: event.reference,
      provider: "paystack",
      status: "pending",
    })
    .select("tenant planId amount currency")
    .lean();
  const invoicePayment = subscriptionPayment
    ? null
    : await paymentModel
        .findOne({
          reference: event.reference,
          provider: "paystack",
          status: "pending",
        })
        .select("tenantId amountKobo")
        .lean();

  if (!subscriptionPayment && !invoicePayment) {
    const alreadyProcessed = await Promise.all([
      subscriptionPaymentModel.exists({
        reference: event.reference,
        provider: "paystack",
      }),
      paymentModel.exists({
        reference: event.reference,
        provider: "paystack",
      }),
    ]);
    return {
      success: true,
      changed: false,
      message: alreadyProcessed.some(Boolean)
        ? "This payment was already processed locally."
        : "No pending local payment needed replay.",
    };
  }

  const localTenantId = subscriptionPayment
    ? subscriptionPayment.tenant.toString()
    : invoicePayment!.tenantId.toString();
  if (eventTenantId && eventTenantId !== localTenantId) {
    return {
      success: false,
      status: 409,
      message: "The local payment does not match this delivery's business.",
    };
  }

  const result = subscriptionPayment
    ? await processProviderPaymentEvent(
        {
          type: "payment.succeeded",
          reference: event.reference,
          amount: subscriptionPayment.amount,
          currency: subscriptionPayment.currency,
          paidAt,
          planId: subscriptionPayment.planId,
        },
        paystackProvider,
        { localOnly: true },
      )
    : await processInvoicePaymentEvent(
        {
          type: "payment.succeeded",
          reference: event.reference,
          amount: invoicePayment!.amountKobo,
          currency: "NGN",
          paidAt,
        },
        { localOnly: true },
      );

  if (result.outcome !== "applied") {
    return {
      success: true,
      changed: false,
      message:
        result.outcome === "duplicate"
          ? "This payment was already applied locally."
          : "No local change was needed.",
    };
  }

  await recordAudit({
    tenantId: result.tenantId ?? eventTenantId ?? localTenantId,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "webhook_event_retried",
    targetType: "webhook_event",
    targetId: eventId,
    summary: `Retried failed webhook delivery ${event.eventType}`,
    metadata: {
      reason: trimmed,
      eventType: event.eventType,
      reference: event.reference,
      outcome: result.outcome,
      processor: result.processor,
    },
    ...auditActorFields(actor),
  });

  return {
    success: true,
    changed: true,
    message: "Webhook delivery replayed locally.",
  };
};
