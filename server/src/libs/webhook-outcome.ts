import {
  type WebhookOutcome,
  type WebhookProcessorResult,
} from "../types/webhook.js";

const PRECEDENCE: Record<WebhookOutcome, number> = {
  error: 4,
  mismatch: 3,
  applied: 2,
  duplicate: 1,
  ignored: 0,
};

/** Bounds a raw provider event name for storage/display. */
export const sanitizeEventName = (raw: unknown): string => {
  const text =
    typeof raw === "string" && raw.trim() ? raw.trim() : "unknown";
  return text.replace(/[^\w.:-]/g, "_").slice(0, 80);
};

/** Maps one normalized payment event back to its provider event name. */
export const normalizedEventName = (type: string): string => {
  switch (type) {
    case "payment.succeeded":
      return "charge.success";
    case "subscription.created":
      return "subscription.create";
    case "subscription.payment_failed":
      return "invoice.payment_failed";
    case "subscription.non_renewing":
      return "subscription.not_renew";
    case "subscription.disabled":
      return "subscription.disable";
    case "dispute.updated":
      return "charge.dispute.updated";
    default:
      return sanitizeEventName(type);
  }
};

export const higherPrecedenceOutcome = (
  current: WebhookOutcome,
  next: WebhookOutcome,
): WebhookOutcome =>
  PRECEDENCE[next] > PRECEDENCE[current] ? next : current;

export type AggregatedWebhookEvent = {
  outcome: WebhookOutcome;
  eventType: string;
  reference?: string;
  tenantId?: string;
};

const isSubstantive = (outcome: WebhookOutcome) =>
  outcome === "applied" || outcome === "mismatch" || outcome === "duplicate";

/**
 * Folds the processors' results for one verified delivery into the single
 * row stored in `webhook_events`.
 */
export const aggregateWebhookResults = (
  results: WebhookProcessorResult[],
  fallbackEventType: string,
): AggregatedWebhookEvent => {
  let outcome: WebhookOutcome = "ignored";
  let eventType = sanitizeEventName(fallbackEventType);
  let reference: string | undefined;
  let referenceFromSubstantive = false;
  let tenantId: string | undefined;
  let tenantIdFromSubstantive = false;

  for (const result of results) {
    outcome = higherPrecedenceOutcome(outcome, result.outcome);
    if (result.eventType) {
      const nextType = sanitizeEventName(result.eventType);
      // Prefer a non-fallback normalized name.
      if (eventType === sanitizeEventName(fallbackEventType) || !eventType) {
        eventType = nextType;
      }
    }
    if (result.reference) {
      if (!reference || (isSubstantive(result.outcome) && !referenceFromSubstantive)) {
        reference = result.reference.slice(0, 100);
        referenceFromSubstantive = isSubstantive(result.outcome);
      }
    }
    if (result.tenantId) {
      if (!tenantId || (isSubstantive(result.outcome) && !tenantIdFromSubstantive)) {
        tenantId = result.tenantId;
        tenantIdFromSubstantive = isSubstantive(result.outcome);
      }
    }
  }

  return {
    outcome,
    eventType,
    ...(reference && { reference }),
    ...(tenantId && { tenantId }),
  };
};
