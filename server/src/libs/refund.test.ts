import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefundableStatus, refundableKobo } from "./refund.js";

test("a fresh payment can be refunded in full", () => {
  assert.equal(
    refundableKobo({ amountKobo: 250_000, refundedKobo: 0 }),
    250_000,
  );
  // Payments recorded before refunds existed have no counter at all.
  assert.equal(refundableKobo({ amountKobo: 250_000 }), 250_000);
});

test("partial refunds leave only the remainder", () => {
  assert.equal(
    refundableKobo({ amountKobo: 250_000, refundedKobo: 100_000 }),
    150_000,
  );
});

test("a fully refunded payment cannot go negative", () => {
  assert.equal(
    refundableKobo({ amountKobo: 250_000, refundedKobo: 250_000 }),
    0,
  );
  assert.equal(
    refundableKobo({ amountKobo: 250_000, refundedKobo: 300_000 }),
    0,
  );
});

test("only money that actually arrived can be refunded", () => {
  assert.equal(isRefundableStatus("succeeded"), true);
  assert.equal(isRefundableStatus("pending"), false);
  assert.equal(isRefundableStatus("failed"), false);
  // Already taken back by the bank; refunding again would double up.
  assert.equal(isRefundableStatus("reversed"), false);
});
