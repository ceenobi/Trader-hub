import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aggregateWebhookResults,
  higherPrecedenceOutcome,
  normalizedEventName,
  sanitizeEventName,
} from "./webhook-outcome.js";
import type { WebhookProcessorResult } from "../types/webhook.js";

test("sanitizeEventName bounds and normalises raw event names", () => {
  assert.equal(sanitizeEventName(undefined), "unknown");
  assert.equal(sanitizeEventName("   "), "unknown");
  assert.equal(sanitizeEventName(42), "unknown");
  assert.equal(sanitizeEventName("  charge.success  "), "charge.success");
  assert.equal(sanitizeEventName("bad event/name<script>"), "bad_event_name_script_");
  assert.equal(sanitizeEventName("a".repeat(120)).length, 80);
});

test("normalized event names map back to provider event names", () => {
  assert.equal(normalizedEventName("payment.succeeded"), "charge.success");
  assert.equal(normalizedEventName("subscription.created"), "subscription.create");
  assert.equal(
    normalizedEventName("subscription.payment_failed"),
    "invoice.payment_failed",
  );
  assert.equal(
    normalizedEventName("subscription.non_renewing"),
    "subscription.not_renew",
  );
  assert.equal(
    normalizedEventName("subscription.disabled"),
    "subscription.disable",
  );
  assert.equal(normalizedEventName("dispute.updated"), "charge.dispute.updated");
  assert.equal(normalizedEventName("unknown.type"), "unknown.type");
});

test("precedence orders error > mismatch > applied > duplicate > ignored", () => {
  assert.equal(higherPrecedenceOutcome("ignored", "duplicate"), "duplicate");
  assert.equal(higherPrecedenceOutcome("duplicate", "applied"), "applied");
  assert.equal(higherPrecedenceOutcome("applied", "mismatch"), "mismatch");
  assert.equal(higherPrecedenceOutcome("mismatch", "error"), "error");
  assert.equal(higherPrecedenceOutcome("error", "applied"), "error");
  assert.equal(higherPrecedenceOutcome("applied", "duplicate"), "applied");
});

const result = (
  overrides: Partial<WebhookProcessorResult> & {
    processor: WebhookProcessorResult["processor"];
    outcome: WebhookProcessorResult["outcome"];
  },
): WebhookProcessorResult => ({
  eventType: "charge.success",
  ...overrides,
});

test("aggregateWebhookResults picks the highest outcome and keeps useful refs", () => {
  const summary = aggregateWebhookResults(
    [
      result({ processor: "chargeback", outcome: "ignored" }),
      result({
        processor: "subscription",
        outcome: "applied",
        reference: "SUB-1",
        tenantId: "t1",
      }),
      result({ processor: "invoice", outcome: "ignored", reference: "IGNORED" }),
    ],
    "fallback.event",
  );
  assert.deepEqual(summary, {
    outcome: "applied",
    eventType: "charge.success",
    reference: "SUB-1",
    tenantId: "t1",
  });
});

test("aggregateWebhookResults prefers substantive refs but keeps mismatch outcome", () => {
  const summary = aggregateWebhookResults(
    [
      result({
        processor: "subscription",
        outcome: "ignored",
        reference: "IGNORED-REF",
        tenantId: "ignored-tenant",
      }),
      result({
        processor: "invoice",
        outcome: "mismatch",
        reference: "MISMATCH-REF",
        tenantId: "mismatch-tenant",
        eventType: "charge.success",
      }),
    ],
    "charge.success",
  );
  assert.equal(summary.outcome, "mismatch");
  assert.equal(summary.reference, "MISMATCH-REF");
  assert.equal(summary.tenantId, "mismatch-tenant");
});

test("aggregateWebhookResults falls back to a sanitized event type and trims references", () => {
  const summary = aggregateWebhookResults(
    [
      result({
        processor: "subscription",
        outcome: "ignored",
        reference: "r".repeat(150),
      }),
    ],
    "charge.success",
  );
  assert.equal(summary.outcome, "ignored");
  assert.equal(summary.eventType, "charge.success");
  assert.equal(summary.reference?.length, 100);

  const unsupported = aggregateWebhookResults([], "unsupported/event");
  assert.equal(unsupported.outcome, "ignored");
  assert.equal(unsupported.eventType, "unsupported_event");
});
