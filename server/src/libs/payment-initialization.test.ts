import assert from "node:assert/strict";
import test from "node:test";
import {
  getPaymentInitializationOutcome,
  getPaymentVerificationOutcome,
  isPaymentInitializationRetryReady,
  isPaymentVerificationRetryReady,
  PAYMENT_INITIALIZATION_RETRY_DELAY_MS,
  PAYMENT_VERIFICATION_RETRY_DELAY_MS,
} from "./payment-initialization.js";

test("payment initialization retries wait until the previous attempt can time out", () => {
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  assert.equal(
    isPaymentInitializationRetryReady(
      undefined,
      createdAt,
      createdAt.getTime() + PAYMENT_INITIALIZATION_RETRY_DELAY_MS - 1,
    ),
    false,
  );
  assert.equal(
    isPaymentInitializationRetryReady(
      undefined,
      createdAt,
      createdAt.getTime() + PAYMENT_INITIALIZATION_RETRY_DELAY_MS,
    ),
    true,
  );
});

test("payment initialization retry delay uses the latest attempt timestamp", () => {
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const retryAt = new Date(
    createdAt.getTime() + PAYMENT_INITIALIZATION_RETRY_DELAY_MS * 2,
  );
  assert.equal(
    isPaymentInitializationRetryReady(
      retryAt,
      createdAt,
      retryAt.getTime() + PAYMENT_INITIALIZATION_RETRY_DELAY_MS - 1,
    ),
    false,
  );
});

test("payment initialization only releases the attempt after a definite rejection", () => {
  assert.equal(getPaymentInitializationOutcome(400, "Invalid plan code"), "rejected");
  assert.equal(
    getPaymentInitializationOutcome(400, "Reference already exists"),
    "uncertain",
  );
  assert.equal(getPaymentInitializationOutcome(503, "Gateway error"), "uncertain");
  assert.equal(getPaymentInitializationOutcome(undefined, "Timeout"), "uncertain");
});

test("payment verification only allows a new attempt when the reference is absent", () => {
  assert.equal(getPaymentVerificationOutcome(404, "Not found"), "not_found");
  assert.equal(
    getPaymentVerificationOutcome(undefined, "Transaction reference not found"),
    "not_found",
  );
  assert.equal(getPaymentVerificationOutcome(503, "Gateway error"), "uncertain");
});

test("first checkout status check verifies immediately, then throttles attempts", () => {
  const firstCheck = new Date("2026-11-23T10:00:00.000Z");
  assert.equal(isPaymentVerificationRetryReady(undefined, firstCheck.getTime()), true);
  assert.equal(
    isPaymentVerificationRetryReady(
      firstCheck,
      firstCheck.getTime() + PAYMENT_VERIFICATION_RETRY_DELAY_MS - 1,
    ),
    false,
  );
  assert.equal(
    isPaymentVerificationRetryReady(
      firstCheck,
      firstCheck.getTime() + PAYMENT_VERIFICATION_RETRY_DELAY_MS,
    ),
    true,
  );
});
