import assert from "node:assert/strict";
import test from "node:test";
import {
  canApplyTransferAction,
  formatTransferReference,
  reconcileTransferReceipt,
} from "./stock-transfer.js";

test("transfer references are zero-padded and grow past four digits", () => {
  assert.equal(formatTransferReference(1), "TRF-0001");
  assert.equal(formatTransferReference(42), "TRF-0042");
  assert.equal(formatTransferReference(12345), "TRF-12345");
});

test("each action only applies to its expected status", () => {
  assert.equal(canApplyTransferAction("requested", "dispatch"), true);
  assert.equal(canApplyTransferAction("requested", "cancel"), true);
  assert.equal(canApplyTransferAction("requested", "receive"), false);
  assert.equal(canApplyTransferAction("in_transit", "receive"), true);
  assert.equal(canApplyTransferAction("in_transit", "dispatch"), false);
  assert.equal(canApplyTransferAction("in_transit", "cancel"), false);
  assert.equal(canApplyTransferAction("received", "receive"), false);
  assert.equal(canApplyTransferAction("received", "cancel"), false);
  assert.equal(canApplyTransferAction("cancelled", "dispatch"), false);
});

test("a full receipt has no shortfall", () => {
  const result = reconcileTransferReceipt({
    sentQuantity: 5,
    receivedQuantity: 5,
    damagedQuantity: 0,
  });
  assert.deepEqual(result, {
    success: true,
    receivedQuantity: 5,
    damagedQuantity: 0,
    shortfallQuantity: 0,
  });
});

test("damaged units are separated from the arrived count", () => {
  const result = reconcileTransferReceipt({
    sentQuantity: 5,
    receivedQuantity: 3,
    damagedQuantity: 1,
  });
  assert.deepEqual(result, {
    success: true,
    receivedQuantity: 3,
    damagedQuantity: 1,
    shortfallQuantity: 1,
  });
});

test("a receipt cannot exceed the dispatched quantity", () => {
  const result = reconcileTransferReceipt({
    sentQuantity: 5,
    receivedQuantity: 4,
    damagedQuantity: 2,
  });
  assert.equal(result.success, false);
});

test("a receipt rejects negative and fractional counts", () => {
  assert.equal(
    reconcileTransferReceipt({
      sentQuantity: 5,
      receivedQuantity: -1,
      damagedQuantity: 0,
    }).success,
    false,
  );
  assert.equal(
    reconcileTransferReceipt({
      sentQuantity: 5,
      receivedQuantity: 1.5,
      damagedQuantity: 0,
    }).success,
    false,
  );
});
