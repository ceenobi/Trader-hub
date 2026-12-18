import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import {
  computePurchaseOrderTotals,
  formatPurchaseOrderReference,
  planPurchaseOrderReceipt,
  purchaseOrderProgress,
} from "./purchase-order.js";
import { readStockQuantity, resolveStockVariantKey } from "./stock-levels.js";

test("purchase order references are zero-padded and never start at zero", () => {
  assert.equal(formatPurchaseOrderReference(1), "PO-0001");
  assert.equal(formatPurchaseOrderReference(42), "PO-0042");
  assert.equal(formatPurchaseOrderReference(12345), "PO-12345");
  assert.equal(formatPurchaseOrderReference(0), "PO-0001");
});

test("purchase order totals and progress add lines up", () => {
  const items = [
    { quantity: 4, unitCostKobo: 250, receivedQuantity: 2 },
    { quantity: 2, unitCostKobo: 1000, receivedQuantity: 2 },
  ];
  assert.equal(computePurchaseOrderTotals(items).subtotalKobo, 3000);
  assert.deepEqual(purchaseOrderProgress(items), {
    ordered: 6,
    received: 4,
    percent: 67,
  });
  assert.deepEqual(purchaseOrderProgress([]), {
    ordered: 0,
    received: 0,
    percent: 0,
  });
});

test("partial receipts move an order to partially received, then received", () => {
  const items = [
    { quantity: 5, receivedQuantity: 0 },
    { quantity: 2, receivedQuantity: 0 },
  ];
  const first = planPurchaseOrderReceipt(items, [{ index: 0, quantity: 3 }]);
  assert.equal(first.success, true);
  if (!first.success) return;
  assert.equal(first.status, "partially_received");
  assert.deepEqual(first.lines, [{ index: 0, quantity: 3 }]);

  const second = planPurchaseOrderReceipt(
    [
      { quantity: 5, receivedQuantity: 3 },
      { quantity: 2, receivedQuantity: 0 },
    ],
    [
      { index: 0, quantity: 2 },
      { index: 1, quantity: 2 },
    ],
  );
  assert.equal(second.success, true);
  if (!second.success) return;
  assert.equal(second.status, "received");
});

test("receipts reject over-receiving, duplicate lines and bad indices", () => {
  const items = [{ quantity: 2, receivedQuantity: 1 }];
  const over = planPurchaseOrderReceipt(items, [{ index: 0, quantity: 2 }]);
  assert.equal(over.success, false);
  if (!over.success) assert.match(over.message, /Only 1 left/);

  const duplicate = planPurchaseOrderReceipt(items, [
    { index: 0, quantity: 1 },
    { index: 0, quantity: 1 },
  ]);
  assert.equal(duplicate.success, false);

  assert.equal(
    planPurchaseOrderReceipt(items, [{ index: 4, quantity: 1 }]).success,
    false,
  );
  assert.equal(planPurchaseOrderReceipt(items, []).success, false);
  assert.equal(
    planPurchaseOrderReceipt(items, [{ index: 0, quantity: 0 }]).success,
    false,
  );
});

test("stock reads target variant rows for current products and product rows for legacy ones", () => {
  const storeId = new Types.ObjectId();
  const otherStore = new Types.ObjectId();
  const product = {
    stockByLocation: [
      { storeId, quantity: 9, condition: "new" as const },
      { storeId, quantity: 2, condition: "damaged" as const },
    ],
    variants: [
      {
        key: "default",
        stockByLocation: [
          { storeId, quantity: 9, condition: "new" as const },
          { storeId, quantity: 2, condition: "damaged" as const },
        ],
      },
    ],
  };
  assert.equal(readStockQuantity(product, storeId, "default"), 9);
  assert.equal(readStockQuantity(product, storeId, "default", "damaged"), 2);
  assert.equal(readStockQuantity(product, otherStore, "default"), 0);
  assert.equal(resolveStockVariantKey(product), "default");
  assert.equal(resolveStockVariantKey(product, "Size:Large"), "Size:Large");
  assert.equal(resolveStockVariantKey({ variants: [] }), undefined);
  assert.equal(
    readStockQuantity(
      {
        stockByLocation: [
          { storeId, quantity: 4, condition: "new" as const },
        ],
      },
      storeId,
      undefined,
    ),
    4,
  );
});
