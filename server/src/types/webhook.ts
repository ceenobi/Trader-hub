export const WEBHOOK_OUTCOMES = [
  "applied",
  "duplicate",
  "ignored",
  "mismatch",
  "error",
] as const;
export type WebhookOutcome = (typeof WEBHOOK_OUTCOMES)[number];

export type WebhookProcessorName = "subscription" | "invoice" | "chargeback";

/** Structured result returned by each webhook processor. */
export type WebhookProcessorResult = {
  processor: WebhookProcessorName;
  outcome: WebhookOutcome;
  eventType: string;
  reference?: string;
  tenantId?: string;
};
