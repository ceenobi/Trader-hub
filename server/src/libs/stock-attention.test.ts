import assert from "node:assert/strict";
import test from "node:test";
import {
  productNeedsStockAttention,
  summariseStockAttention,
  type StockAttentionProduct,
} from "./stock-attention.js";

const DEFAULT = 10;
const thresholds = new Map([
  ["shop", 10],
  ["warehouse", 50],
]);

const product = (
  rows: Array<{ storeId: string; quantity: number; condition?: string }>,
  reorderPoints?: Array<{ storeId: string; value: number }>,
): StockAttentionProduct => ({
  stockByLocation: rows,
  reorderPoints,
});

test("empty everywhere is out of stock", () => {
  const result = productNeedsStockAttention(
    product([
      { storeId: "shop", quantity: 0 },
      { storeId: "warehouse", quantity: 0 },
    ]),
    thresholds,
    DEFAULT,
  );
  assert.deepEqual(result, { needsAttention: true, isOut: true });
});

test("at or under the store threshold is low", () => {
  assert.equal(
    productNeedsStockAttention(
      product([{ storeId: "shop", quantity: 10 }]),
      thresholds,
      DEFAULT,
    ).needsAttention,
    true,
  );
  assert.equal(
    productNeedsStockAttention(
      product([{ storeId: "shop", quantity: 11 }]),
      thresholds,
      DEFAULT,
    ).needsAttention,
    false,
  );
  // The warehouse threshold is 50, so 30 there is low even though 30 > 10.
  assert.equal(
    productNeedsStockAttention(
      product([{ storeId: "warehouse", quantity: 30 }]),
      thresholds,
      DEFAULT,
    ).needsAttention,
    true,
  );
});

test("a product reorder point overrides the store threshold", () => {
  assert.equal(
    productNeedsStockAttention(
      product([{ storeId: "shop", quantity: 8 }], [{ storeId: "shop", value: 5 }]),
      thresholds,
      DEFAULT,
    ).needsAttention,
    false,
  );
  assert.equal(
    productNeedsStockAttention(
      product([{ storeId: "shop", quantity: 4 }], [{ storeId: "shop", value: 5 }]),
      thresholds,
      DEFAULT,
    ).needsAttention,
    true,
  );
});

test("damaged rows neither trigger nor hide the warning", () => {
  const onlyDamaged = productNeedsStockAttention(
    product([
      { storeId: "shop", quantity: 0 },
      { storeId: "shop", quantity: 40, condition: "damaged" },
    ]),
    thresholds,
    DEFAULT,
  );
  assert.equal(onlyDamaged.isOut, true);

  const healthyNew = productNeedsStockAttention(
    product([
      { storeId: "shop", quantity: 20 },
      { storeId: "shop", quantity: 0, condition: "damaged" },
    ]),
    thresholds,
    DEFAULT,
  );
  assert.equal(healthyNew.needsAttention, false);
});

test("a product with no stock rows is not flagged", () => {
  assert.deepEqual(
    productNeedsStockAttention(product([]), thresholds, DEFAULT),
    { needsAttention: false, isOut: false },
  );
});

test("summary counts out separately from low", () => {
  const summary = summariseStockAttention(
    [
      product([{ storeId: "shop", quantity: 0 }]),
      product([{ storeId: "shop", quantity: 3 }]),
      product([{ storeId: "shop", quantity: 100 }]),
    ],
    thresholds,
    DEFAULT,
  );
  assert.deepEqual(summary, { attention: 2, out: 1, low: 1 });
});
