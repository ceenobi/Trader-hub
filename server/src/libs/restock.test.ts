import assert from "node:assert/strict";
import test from "node:test";
import { estimateVelocity } from "./sales-velocity.js";
import {
  RESTOCK_COVER_DAYS,
  describeRestockNeed,
  planRestockQuantity,
  restockUrgencyRank,
} from "./restock.js";

const noSales = estimateVelocity({ unitsSold: 0, quantity: 40, windowDays: 30 });
// 60 sold in 30 days = 2/day.
const fast = estimateVelocity({ unitsSold: 60, quantity: 4, windowDays: 30 });

test("restock reasons mirror low-stock rules and prioritise out-of-stock", () => {
  assert.equal(
    describeRestockNeed({
      quantity: 0,
      threshold: 5,
      leadTimeDays: 7,
      estimate: noSales,
    }),
    "out_of_stock",
  );
  assert.equal(
    describeRestockNeed({
      quantity: 5,
      threshold: 5,
      leadTimeDays: 7,
      estimate: noSales,
    }),
    "below_threshold",
  );
  // Running out before the lead time is more urgent than merely being low.
  assert.equal(
    describeRestockNeed({
      quantity: 4,
      threshold: 5,
      leadTimeDays: 7,
      estimate: fast,
    }),
    "run_out_before_lead_time",
  );
  assert.equal(
    describeRestockNeed({
      quantity: 4,
      threshold: 0,
      leadTimeDays: 7,
      estimate: fast,
    }),
    "run_out_before_lead_time",
  );
  assert.equal(
    describeRestockNeed({
      quantity: 4,
      threshold: 0,
      leadTimeDays: 1,
      estimate: fast,
    }),
    null,
  );
  assert.equal(
    describeRestockNeed({
      quantity: 40,
      threshold: 5,
      leadTimeDays: 7,
      estimate: noSales,
    }),
    null,
  );
});

test("restock quantity covers lead time plus buffer from the sales rate", () => {
  // 2/day * (7 + 14) = 42 target, 4 on hand -> 38.
  assert.equal(
    planRestockQuantity({
      quantity: 4,
      threshold: 5,
      leadTimeDays: 7,
      estimate: fast,
      incomingQuantity: 0,
    }),
    2 * (7 + RESTOCK_COVER_DAYS) - 4,
  );
  // Open purchase orders reduce the quantity so stock is not ordered twice.
  assert.equal(
    planRestockQuantity({
      quantity: 4,
      threshold: 5,
      leadTimeDays: 7,
      estimate: fast,
      incomingQuantity: 10,
    }),
    2 * (7 + RESTOCK_COVER_DAYS) - 14,
  );
  // Incoming stock already above target means nothing to order.
  assert.equal(
    planRestockQuantity({
      quantity: 4,
      threshold: 5,
      leadTimeDays: 7,
      estimate: fast,
      incomingQuantity: 100,
    }),
    0,
  );
});

test("without a trustworthy rate the fallback is twice the threshold", () => {
  assert.equal(
    planRestockQuantity({
      quantity: 3,
      threshold: 10,
      leadTimeDays: 7,
      estimate: noSales,
      incomingQuantity: 0,
    }),
    17,
  );
  assert.equal(
    planRestockQuantity({
      quantity: 3,
      threshold: 10,
      leadTimeDays: 7,
      estimate: noSales,
      incomingQuantity: 17,
    }),
    0,
  );
});

test("restock urgency ranks out-of-stock first and low stock last", () => {
  assert.ok(
    restockUrgencyRank("out_of_stock") <
      restockUrgencyRank("run_out_before_lead_time"),
  );
  assert.ok(
    restockUrgencyRank("run_out_before_lead_time") <
      restockUrgencyRank("below_threshold"),
  );
});
