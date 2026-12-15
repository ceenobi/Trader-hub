import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_LOST_DISPUTES,
  SUSPENSION_WINDOW_DAYS,
  disputeOutcome,
  planReversal,
  shouldSuspendOnlinePayments,
  suspensionWindowStart,
} from "./chargeback.js";

test("a dispute only counts once it is resolved", () => {
  for (const status of [
    "awaiting-merchant-feedback",
    "awaiting-bank-feedback",
    "pending",
    "archived",
  ]) {
    assert.equal(
      disputeOutcome({ status, transactionStatus: "success" }),
      "pending",
      status,
    );
  }
});

test("a reversed transaction is a loss whatever the wording says", () => {
  assert.equal(
    disputeOutcome({
      status: "resolved",
      resolution: "declined",
      transactionStatus: "reversed",
    }),
    "lost",
  );
});

test("accepting or auto-accepting a chargeback is a loss", () => {
  assert.equal(
    disputeOutcome({
      status: "resolved",
      resolution: "merchant-accepted",
      transactionStatus: "reversed",
    }),
    "lost",
  );
  assert.equal(
    disputeOutcome({
      status: "resolved",
      resolution: "auto-accepted",
      transactionStatus: "reversed",
    }),
    "lost",
  );
});

test("a resolved dispute that was not reversed is a win", () => {
  assert.equal(
    disputeOutcome({
      status: "resolved",
      resolution: "declined",
      transactionStatus: "success",
    }),
    "won",
  );
});

test("reversal hits the invoice the customer paid first", () => {
  const plan = planReversal({
    allocations: [
      { invoiceId: "older", amountKobo: 400_000 },
      { invoiceId: "paid", amountKobo: 600_000 },
    ],
    paidInvoiceId: "paid",
    amountKobo: 700_000,
  });

  assert.deepEqual(plan.invoiceReversals, [
    { invoiceId: "paid", amountKobo: 600_000 },
    { invoiceId: "older", amountKobo: 100_000 },
  ]);
  assert.equal(plan.unallocatedKobo, 0);
});

test("a reversal larger than the allocations leaves money for customer credit", () => {
  const plan = planReversal({
    allocations: [{ invoiceId: "paid", amountKobo: 500_000 }],
    paidInvoiceId: "paid",
    amountKobo: 650_000,
  });

  assert.deepEqual(plan.invoiceReversals, [
    { invoiceId: "paid", amountKobo: 500_000 },
  ]);
  assert.equal(plan.unallocatedKobo, 150_000);
});

test("with nothing recorded, the whole amount is unallocated", () => {
  // The service substitutes the paid invoice before calling this, so an empty
  // list here means "no invoice was ever credited".
  const plan = planReversal({
    allocations: [],
    paidInvoiceId: "paid",
    amountKobo: 250_000,
  });

  assert.deepEqual(plan.invoiceReversals, []);
  assert.equal(plan.unallocatedKobo, 250_000);
});

test("online payments pause on the second loss inside the window", () => {
  assert.equal(
    shouldSuspendOnlinePayments({ lostInWindow: MAX_LOST_DISPUTES - 1, alreadySuspended: false }),
    false,
  );
  assert.equal(
    shouldSuspendOnlinePayments({ lostInWindow: MAX_LOST_DISPUTES, alreadySuspended: false }),
    true,
  );
  // Already paused: do not re-announce it.
  assert.equal(
    shouldSuspendOnlinePayments({ lostInWindow: MAX_LOST_DISPUTES, alreadySuspended: true }),
    false,
  );
});

test("the suspension window is the documented number of days back", () => {
  const now = new Date("2026-03-31T12:00:00.000Z");
  const start = suspensionWindowStart(now);
  const days =
    (now.getTime() - start.getTime()) / (24 * 60 * 60 * 1000);
  assert.equal(days, SUSPENSION_WINDOW_DAYS);
});
