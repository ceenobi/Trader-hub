import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { addBillingPeriod, getNextPeriodEnd } from "./billing-period.js";
import { verifyPaystackWebhookSignature } from "./paystack-webhook-signature.js";
import { BILLING_PLANS } from "../types/subscription.js";

test("billing plans use the configured NGN subunit amounts and intervals", () => {
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(BILLING_PLANS).map(([id, plan]) => [
        id,
        [plan.amount, plan.currency, plan.interval],
      ]),
    ),
    {
      monthly: [500_000, "NGN", "monthly"],
      "six-months": [2_700_000, "NGN", "biannually"],
      annual: [4_800_000, "NGN", "annually"],
    },
  );
});

test("billing period calculation clamps month-end dates and uses UTC", () => {
  assert.equal(
    addBillingPeriod(new Date("2025-01-31T12:00:00.000Z"), 1).toISOString(),
    "2025-02-28T12:00:00.000Z",
  );
  assert.equal(
    addBillingPeriod(new Date("2024-02-29T12:00:00.000Z"), 12).toISOString(),
    "2025-02-28T12:00:00.000Z",
  );
});

test("provider next-payment date takes precedence when it follows the charge", () => {
  const paidAt = new Date("2025-01-01T12:00:00.000Z");
  const nextPaymentAt = new Date("2025-07-01T12:00:00.000Z");
  assert.equal(
    getNextPeriodEnd(paidAt, nextPaymentAt, undefined, 6).toISOString(),
    nextPaymentAt.toISOString(),
  );
});

test("webhook signatures are verified against exact request bytes", () => {
  const secret = "test-paystack-secret";
  const body = Buffer.from('{"event":"charge.success"}');
  const signature = createHmac("sha512", secret).update(body).digest("hex");

  assert.equal(verifyPaystackWebhookSignature(body, signature, secret), true);
  assert.equal(
    verifyPaystackWebhookSignature(Buffer.from('{"event":"charge.failed"}'), signature, secret),
    false,
  );
  assert.equal(verifyPaystackWebhookSignature(body, "invalid", secret), false);
});
