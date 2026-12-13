import assert from "node:assert/strict";
import test from "node:test";
import {
  availableWindowDays,
  estimateVelocity,
  isStockAtRisk,
  planRebalance,
  velocityWindowStart,
} from "./sales-velocity.js";

test("no sales in the window gives no rate and no run-out", () => {
  const estimate = estimateVelocity({ unitsSold: 0, quantity: 40, windowDays: 30 });
  assert.equal(estimate.basis, "no_sales");
  assert.equal(estimate.perDay, 0);
  assert.equal(estimate.daysOfStockLeft, null);
});

test("too few sales or too short a history is not turned into a rate", () => {
  const fewSales = estimateVelocity({ unitsSold: 2, quantity: 40, windowDays: 30 });
  assert.equal(fewSales.basis, "too_few_sales");
  assert.equal(fewSales.daysOfStockLeft, null);

  const newProduct = estimateVelocity({ unitsSold: 12, quantity: 40, windowDays: 3 });
  assert.equal(newProduct.basis, "too_few_sales");
  assert.equal(newProduct.daysOfStockLeft, null);
});

test("a real rate becomes whole days of stock left", () => {
  // 12 sold in 30 days = 0.4/day; 10 units left = 25 days.
  const estimate = estimateVelocity({ unitsSold: 12, quantity: 10, windowDays: 30 });
  assert.equal(estimate.basis, "velocity");
  assert.equal(estimate.perDay, 0.4);
  assert.equal(estimate.daysOfStockLeft, 25);
});

test("run-out rounds down so the trader is warned early", () => {
  // 30 sold in 7 days = 4.29/day; 10 units left = 2.33 days -> 2.
  const estimate = estimateVelocity({ unitsSold: 30, quantity: 10, windowDays: 7 });
  assert.equal(estimate.daysOfStockLeft, 2);
});

test("an empty location is zero days, not an unknown", () => {
  const estimate = estimateVelocity({ unitsSold: 30, quantity: 0, windowDays: 30 });
  assert.equal(estimate.daysOfStockLeft, 0);
});

test("a new product is measured from its own age", () => {
  const now = new Date("2026-12-12T10:00:00.000Z");
  assert.equal(
    availableWindowDays(new Date("2026-12-05T10:00:00.000Z"), now),
    7,
  );
  assert.equal(
    availableWindowDays(new Date("2026-06-01T10:00:00.000Z"), now),
    30,
  );
  // Future or missing timestamps never produce a zero-day divisor.
  assert.equal(availableWindowDays(undefined, now), 1);
  assert.equal(
    availableWindowDays(new Date("2026-12-20T10:00:00.000Z"), now),
    1,
  );
});

test("the window starts 29 Lagos days before now", () => {
  const start = velocityWindowStart(new Date("2026-12-12T10:30:00.000Z"));
  // Lagos midnight on 2026-12-12 is 2026-12-11T23:00Z; minus 29 days.
  assert.equal(start.toISOString(), "2026-11-12T23:00:00.000Z");
});

test("stock is at risk when empty, under threshold, or running out before a restock", () => {
  const runningOut = estimateVelocity({ unitsSold: 60, quantity: 5, windowDays: 30 });
  assert.equal(isStockAtRisk({ quantity: 0, threshold: 0, leadTimeDays: 7, estimate: runningOut }), true);
  assert.equal(isStockAtRisk({ quantity: 8, threshold: 10, leadTimeDays: 7, estimate: runningOut }), true);
  // 5 units at 2/day is 2 days left, inside a 7-day lead time.
  assert.equal(isStockAtRisk({ quantity: 5, threshold: 0, leadTimeDays: 7, estimate: runningOut }), true);
  // The same stock with a 1-day lead time is fine.
  assert.equal(isStockAtRisk({ quantity: 5, threshold: 0, leadTimeDays: 1, estimate: runningOut }), false);
});

test("no sales history keeps the threshold rule and never alerts on rate", () => {
  const noSales = estimateVelocity({ unitsSold: 0, quantity: 500, windowDays: 30 });
  assert.equal(isStockAtRisk({ quantity: 500, threshold: 10, leadTimeDays: 30, estimate: noSales }), false);
  assert.equal(isStockAtRisk({ quantity: 9, threshold: 10, leadTimeDays: 30, estimate: noSales }), true);
});

const location = (
  storeId: string,
  quantity: number,
  unitsSold: number,
  { threshold = 10, leadTimeDays = 7, windowDays = 30 } = {},
) => ({
  storeId,
  quantity,
  threshold,
  leadTimeDays,
  estimate: estimateVelocity({ unitsSold, quantity, windowDays }),
});

test("rebalance moves stock from a surplus location to one about to run out", () => {
  // Shop: 60 sold in 30 days (2/day), 4 left, lead time 7 -> needs 10.
  // Warehouse: 100 in stock, nothing sold, threshold 10 -> 90 spare.
  const moves = planRebalance([
    location("shop", 4, 60),
    location("warehouse", 100, 0),
  ]);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].from.storeId, "warehouse");
  assert.equal(moves[0].to.storeId, "shop");
  assert.equal(moves[0].quantity, 10);
});

test("a location that is itself running out is never a source", () => {
  // Both locations sell 2/day with 4 left; neither can spare stock.
  const moves = planRebalance([
    location("a", 4, 60),
    location("b", 4, 60),
  ]);
  assert.equal(moves.length, 0);
});

test("two urgent locations never promise the same units twice", () => {
  // Warehouse has 15 spare above its threshold of 10. Each shop needs 12.
  const moves = planRebalance([
    location("shop-a", 2, 60),
    location("shop-b", 2, 60),
    location("warehouse", 25, 0),
  ]);
  assert.equal(moves.length, 2);
  assert.deepEqual(
    moves.map((move) => move.quantity),
    [12, 3],
  );
});

test("nothing is suggested while the destination is covered", () => {
  // 2/day with 100 left is 50 days, well past a 7-day lead time.
  const moves = planRebalance([
    location("shop", 100, 60),
    location("warehouse", 100, 0),
  ]);
  assert.equal(moves.length, 0);
});
