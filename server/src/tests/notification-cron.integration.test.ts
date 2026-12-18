import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * Continuous states become inbox history. An in-transit transfer whose
 * expected arrival passed alerts once, and transfers without an ETA or not
 * yet on the road stay quiet.
 */
test("notification cron alerts once for overdue in-transit transfers", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [{ runNotificationCron }, { default: stockTransferModel }, { default: notificationModel }] =
      await Promise.all([
        import("../jobs/notification-cron.js"),
        import("../models/stock-transfer.model.js"),
        import("../models/notification.model.js"),
      ]);

    await Promise.all([stockTransferModel.init(), notificationModel.init()]);

    const tenantId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const productId = new Types.ObjectId();
    const fromStoreId = new Types.ObjectId();
    const toStoreId = new Types.ObjectId();
    const past = new Date(Date.now() - 60 * 60 * 1000);
    const future = new Date(Date.now() + 60 * 60 * 1000);

    const base = {
      tenantId,
      productId,
      fromStoreId,
      toStoreId,
      quantity: 2,
      requestedBy: userId,
    };

    const [overdue, onTime, requested] = await stockTransferModel.create([
      {
        ...base,
        reference: "TR-OVERDUE",
        status: "in_transit",
        sentAt: past,
        expectedArrivalAt: past,
      },
      {
        ...base,
        reference: "TR-ON-TIME",
        status: "in_transit",
        sentAt: new Date(),
        expectedArrivalAt: future,
      },
      {
        ...base,
        reference: "TR-REQUESTED",
        status: "requested",
        expectedArrivalAt: past,
      },
    ]);

    const first = await runNotificationCron();
    assert.equal(first.overdueTransfers, 1);

    const rows = await notificationModel
      .find({ tenantId, type: "transfer_overdue" })
      .lean();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].dedupeKey, `transfer_overdue:${overdue._id.toString()}`);
    assert.equal(rows[0].href, `/dashboard/transfers/${overdue._id.toString()}`);
    assert.match(rows[0].title, /TR-OVERDUE/);
    assert.ok(rows.every((row) => !row.title.includes("TR-ON-TIME")));
    assert.ok(rows.every((row) => !row.title.includes("TR-REQUESTED")));
    assert.ok(onTime.expectedArrivalAt && onTime.expectedArrivalAt > new Date());
    assert.equal(requested.status, "requested");

    // Running the cron again must not duplicate the same alert.
    const second = await runNotificationCron();
    assert.equal(second.overdueTransfers, 1);
    assert.equal(
      await notificationModel.countDocuments({ tenantId, type: "transfer_overdue" }),
      1,
    );
  } finally {
    await db.close();
  }
});

/**
 * Purchase orders past their expected delivery date alert once, only while
 * they are still waiting for goods. Drafts and cancelled orders stay quiet.
 */
test("notification cron alerts once for overdue purchase orders", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { runNotificationCron },
      { default: purchaseOrderModel },
      { default: notificationModel },
    ] = await Promise.all([
      import("../jobs/notification-cron.js"),
      import("../models/purchase-order.model.js"),
      import("../models/notification.model.js"),
    ]);

    await Promise.all([purchaseOrderModel.init(), notificationModel.init()]);

    const tenantId = new Types.ObjectId();
    const supplierId = new Types.ObjectId();
    const storeId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const productId = new Types.ObjectId();
    const past = new Date(Date.now() - 60 * 60 * 1000);
    const future = new Date(Date.now() + 60 * 60 * 1000);

    const base = {
      tenantId,
      supplierId,
      supplierSnapshot: { name: "Lagos Wholesale", phone: "08011112222" },
      storeId,
      items: [
        {
          productId,
          name: "Rice",
          quantity: 5,
          receivedQuantity: 0,
          unitCostKobo: 1000,
          lineTotalKobo: 5000,
        },
      ],
      subtotalKobo: 5000,
      createdBy: userId,
    };

    const [overdue, partialOverdue, draftOverdue] =
      await purchaseOrderModel.create([
        {
          ...base,
          reference: "PO-OVERDUE",
          status: "ordered",
          expectedAt: past,
        },
        {
          ...base,
          reference: "PO-PARTIAL",
          status: "partially_received",
          expectedAt: past,
        },
        {
          ...base,
          reference: "PO-DRAFT",
          status: "draft",
          expectedAt: past,
        },
        {
          ...base,
          reference: "PO-ON-TIME",
          status: "ordered",
          expectedAt: future,
        },
      ]);

    const first = await runNotificationCron();
    assert.equal(first.overduePurchaseOrders, 2);

    const rows = await notificationModel
      .find({ tenantId, type: "purchase_order_overdue" })
      .lean();
    assert.equal(rows.length, 2);
    assert.ok(
      rows.some(
        (row) =>
          row.dedupeKey === `purchase_order_overdue:${overdue._id.toString()}` &&
          row.href === `/dashboard/purchase-orders/${overdue._id.toString()}` &&
          /PO-OVERDUE/.test(row.title),
      ),
    );
    assert.ok(
      rows.some(
        (row) =>
          row.dedupeKey ===
          `purchase_order_overdue:${partialOverdue._id.toString()}`,
      ),
    );
    assert.ok(
      rows.every(
        (row) =>
          !row.title.includes("PO-DRAFT") && !row.title.includes("PO-ON-TIME"),
      ),
    );
    assert.equal(draftOverdue.status, "draft");

    const second = await runNotificationCron();
    assert.equal(second.overduePurchaseOrders, 2);
    assert.equal(
      await notificationModel.countDocuments({
        tenantId,
        type: "purchase_order_overdue",
      }),
      2,
    );
  } finally {
    await db.close();
  }
});
