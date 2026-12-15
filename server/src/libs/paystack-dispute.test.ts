import assert from "node:assert/strict";
import { test } from "node:test";
import { paystackProvider } from "../services/paystack.provider.js";

/**
 * The dispute payloads below follow the shape Paystack documents for
 * charge.dispute.create and charge.dispute.resolve: the collected amount sits
 * on `transaction`, and a lost chargeback shows up as `transaction.status:
 * "reversed"`.
 */
const disputeData = (overrides: Record<string, unknown> = {}) => ({
  id: 358949,
  status: "awaiting-merchant-feedback",
  resolution: null,
  reason: "Not received",
  refund_amount: null,
  currency: "NGN",
  transaction: {
    reference: "INVPAY-abc123",
    amount: 570_000,
    status: "success",
  },
  created_at: "2026-02-01T09:00:00.000Z",
  due_at: "2026-02-08T09:00:00.000Z",
  ...overrides,
});

test("a new dispute is normalised with its reference and amount", () => {
  const event = paystackProvider.normalizeWebhookEvent({
    event: "charge.dispute.create",
    data: disputeData(),
  });

  assert.equal(event?.type, "dispute.updated");
  if (event?.type !== "dispute.updated") return;

  assert.equal(event.stage, "opened");
  assert.equal(event.disputeId, "358949");
  assert.equal(event.reference, "INVPAY-abc123");
  assert.equal(event.status, "awaiting-merchant-feedback");
  assert.equal(event.transactionStatus, "success");
  assert.equal(event.amountKobo, 570_000);
  assert.equal(event.reason, "Not received");
  assert.deepEqual(event.openedAt, new Date("2026-02-01T09:00:00.000Z"));
  assert.deepEqual(event.dueAt, new Date("2026-02-08T09:00:00.000Z"));
  // Still in flight: nothing has been refunded yet.
  assert.equal(event.refundAmountKobo, undefined);
});

test("a resolved, reversed dispute carries the loss signal through", () => {
  const event = paystackProvider.normalizeWebhookEvent({
    event: "charge.dispute.resolve",
    data: disputeData({
      status: "resolved",
      resolution: "declined",
      refund_amount: 570_000,
      transaction: {
        reference: "INVPAY-abc123",
        amount: 570_000,
        status: "reversed",
      },
    }),
  });

  assert.equal(event?.type, "dispute.updated");
  if (event?.type !== "dispute.updated") return;
  assert.equal(event.stage, "resolved");
  assert.equal(event.transactionStatus, "reversed");
  assert.equal(event.refundAmountKobo, 570_000);
});

test("a dispute without a transaction reference is ignored", () => {
  assert.equal(
    paystackProvider.normalizeWebhookEvent({
      event: "charge.dispute.remind",
      data: disputeData({ transaction: { amount: 570_000 } }),
    }),
    null,
  );
});
