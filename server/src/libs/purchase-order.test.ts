import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import {
  computePurchaseOrderTotals,
  formatPurchaseOrderReference,
  planPurchaseOrderCancellation,
  planPurchaseOrderReceipt,
  planPurchaseOrderReturn,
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

test("receipts ignore cancelled quantities and can still complete the order", () => {
  const plan = planPurchaseOrderReceipt(
    [{ quantity: 5, receivedQuantity: 2, cancelledQuantity: 3 }],
    [{ index: 0, quantity: 3 }],
  );
  assert.equal(plan.success, false);
  if (!plan.success) assert.match(plan.message, /Only 0 left/);

  const complete = planPurchaseOrderReceipt(
    [
      { quantity: 5, receivedQuantity: 2, cancelledQuantity: 2 },
      { quantity: 3, receivedQuantity: 0, cancelledQuantity: 3 },
    ],
    [{ index: 0, quantity: 1 }],
  );
  assert.equal(complete.success, true);
  if (complete.success) assert.equal(complete.status, "received");
});

test("returns are capped by received stock and never repeat a line", () => {
  const items = [
    { quantity: 5, receivedQuantity: 4, returnedQuantity: 1 },
    { quantity: 2, receivedQuantity: 0 },
  ];
  assert.deepEqual(planPurchaseOrderReturn(items, [{ index: 0, quantity: 3 }]), {
    success: true,
    lines: [{ index: 0, quantity: 3 }],
  });

  const tooMany = planPurchaseOrderReturn(items, [{ index: 0, quantity: 4 }]);
  assert.equal(tooMany.success, false);
  if (!tooMany.success) assert.match(tooMany.message, /Only 3 left/);

  const noneLeft = planPurchaseOrderReturn(items, [{ index: 1, quantity: 1 }]);
  assert.equal(noneLeft.success, false);
  if (!noneLeft.success) assert.match(noneLeft.message, /Only 0 left/);

  assert.equal(planPurchaseOrderReturn(items, []).success, false);
  assert.equal(
    planPurchaseOrderReturn(items, [{ index: 0, quantity: 0 }]).success,
    false,
  );
  assert.equal(
    planPurchaseOrderReturn(items, [
      { index: 0, quantity: 1 },
      { index: 0, quantity: 1 },
    ]).success,
    false,
  );
  assert.equal(
    planPurchaseOrderReturn(items, [{ index: 5, quantity: 1 }]).success,
    false,
  );
});

test("cancellation can close the whole order or only part of the remainder", () => {
  const items = [
    { quantity: 10, receivedQuantity: 4 },
    { quantity: 2, receivedQuantity: 0 },
  ];

  const all = planPurchaseOrderCancellation(items);
  assert.equal(all.success, true);
  if (all.success) {
    assert.deepEqual(all.lines, [
      { index: 0, quantity: 6 },
      { index: 1, quantity: 2 },
    ]);
    assert.equal(all.status, "cancelled");
  }

  const partial = planPurchaseOrderCancellation(items, [
    { index: 0, quantity: 2 },
    { index: 1, quantity: 1 },
  ]);
  assert.equal(partial.success, true);
  if (partial.success) {
    assert.equal(partial.status, "partially_received");
  }

  const finish = planPurchaseOrderCancellation(
    [
      { quantity: 10, receivedQuantity: 4, cancelledQuantity: 2 },
      { quantity: 2, receivedQuantity: 0, cancelledQuantity: 1 },
    ],
    [
      { index: 0, quantity: 4 },
      { index: 1, quantity: 1 },
    ],
  );
  assert.equal(finish.success, true);
  if (finish.success) assert.equal(finish.status, "cancelled");

  const orderedPartial = planPurchaseOrderCancellation(
    [{ quantity: 3, receivedQuantity: 0 }],
    [{ index: 0, quantity: 1 }],
  );
  assert.equal(orderedPartial.success, true);
  if (orderedPartial.success) assert.equal(orderedPartial.status, "ordered");

  const over = planPurchaseOrderCancellation(items, [
    { index: 0, quantity: 7 },
  ]);
  assert.equal(over.success, false);
  if (!over.success) assert.match(over.message, /Only 6 left/);

  assert.equal(planPurchaseOrderCancellation(items, []).success, false);
  assert.equal(
    planPurchaseOrderCancellation(items, [{ index: 0, quantity: 0 }]).success,
    false,
  );
  assert.equal(
    planPurchaseOrderCancellation(
      [{ quantity: 1, receivedQuantity: 1 }],
      undefined,
    ).success,
    false,
  );
  assert.equal(
    planPurchaseOrderCancellation(items, [
      { index: 0, quantity: 1 },
      { index: 0, quantity: 1 },
    ]).success,
    false,
  );
  assert.equal(
    planPurchaseOrderCancellation(items, [{ index: 4, quantity: 1 }]).success,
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
