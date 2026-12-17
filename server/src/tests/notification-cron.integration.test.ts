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
