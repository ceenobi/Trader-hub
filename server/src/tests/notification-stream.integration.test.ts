import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

const waitFor = async (
  condition: () => boolean,
  timeoutMs = 15_000,
): Promise<void> => {
  const startedAt = Date.now();
  while (!condition()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error("Timed out waiting for notification stream event");
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

/**
 * The SSE stream does not keep state in the API process: each instance watches
 * MongoDB's `notifications` change stream. This proves that a notification
 * written on a different connection (another API instance) reaches a
 * subscriber here, that tenants are isolated, and that unsubscribing stops
 * delivery. It needs a replica-set MongoDB because change streams require one.
 */
test("notification change-stream fan-out reaches subscribers from another connection and stays tenant-scoped", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  const mongoose = (await import("mongoose")).default;
  const stream = await import("../libs/notification-stream.js");
  let other: Awaited<ReturnType<typeof mongoose.createConnection>> | null =
    null;

  const tenantA = new Types.ObjectId();
  const tenantB = new Types.ObjectId();
  const receivedA: string[] = [];
  const receivedB: string[] = [];

  const unsubscribeA = stream.subscribeToNotifications(
    tenantA.toString(),
    (event) => receivedA.push(event),
  );
  const unsubscribeB = stream.subscribeToNotifications(
    tenantB.toString(),
    (event) => receivedB.push(event),
  );

  const insertNotification = async (tenantId: Types.ObjectId) => {
    if (!other) {
      other = await mongoose
        .createConnection(process.env.TEST_MONGO_URI!, {
          dbName: process.env.DB_NAME,
        })
        .asPromise();
    }
    await other.collection("notifications").insertOne({
      tenantId,
      type: "test_event",
      audience: "all",
      title: "Test event",
      message: "Written by another API instance",
      href: "/dashboard",
      readBy: [],
      dismissedBy: [],
      createdAt: new Date(),
    });
  };

  try {
    // The change stream opens asynchronously. Probe with inserts until the
    // first one is observed instead of assuming it was ready immediately.
    const probeDeadline = Date.now() + 15_000;
    while (receivedA.length === 0) {
      if (Date.now() > probeDeadline) {
        throw new Error(
          "Timed out waiting for the notification change stream to open",
        );
      }
      await insertNotification(tenantA);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.ok(
      receivedA.every((event) => event === "notifications"),
      "stream sends only content-free event names",
    );
    assert.equal(receivedB.length, 0);

    // An event for the other tenant reaches only that tenant's subscriber.
    const aCount = receivedA.length;
    await insertNotification(tenantB);
    await waitFor(() => receivedB.length === 1);
    assert.equal(receivedA.length, aCount);
    assert.deepEqual(receivedB, ["notifications"]);

    // After unsubscribe, a later write produces no more events for that client.
    unsubscribeA();
    await insertNotification(tenantA);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(receivedA.length, aCount);
  } finally {
    unsubscribeA();
    unsubscribeB();
    await stream.stopNotificationStream();
    await other.close().catch(() => undefined);
    await db.close();
  }
});
