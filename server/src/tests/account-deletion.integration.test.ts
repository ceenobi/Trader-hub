import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * Deleting a business must remove every record it owns - including the
 * Better Auth rows - and must not touch another business.
 *
 * This is the regression test for two real bugs: collections missing from
 * `deleteTenantData` (customer records were left behind) and raw-driver
 * filters that matched nothing because they compared a string id to an
 * ObjectId (`DELETE /v1/auth/account` rejected every password).
 */
test("deleting a tenant removes all of its records and auth rows, and leaves other tenants alone", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  // The auth handle is Better Auth's database wrapper, not a client we can
  // close; the test runner is started with --test-force-exit for that reason.
  try {
    const [{ default: tenantModel }, { default: storeModel }, { default: productModel }, { default: stockTransferModel }, { default: StockAdjustment }, { default: customerModel }, { default: invoiceModel }, { default: paymentModel }, { default: LocationActivity }, { default: invitationModel }, { default: subscriptionModel }, { default: subscriptionPaymentModel }, { default: notificationModel }, { default: EmailQueue }, { WebhookEvent }, { deleteTenantData }, { authDb }, { default: AuditLog }, { default: supplierModel }, { default: purchaseOrderModel }, { default: productAliasModel }, { default: verificationSubmissionModel }] =
      await Promise.all([
        import("../models/tenant.model.js"),
        import("../models/store.model.js"),
        import("../models/product.model.js"),
        import("../models/stock-transfer.model.js"),
        import("../models/stock-adjustment.model.js"),
        import("../models/customer.model.js"),
        import("../models/invoice.model.js"),
        import("../models/payment.model.js"),
        import("../models/location-activity.model.js"),
        import("../models/invitation.model.js"),
        import("../models/subscription.model.js"),
        import("../models/subscription-payment.model.js"),
        import("../models/notification.model.js"),
        import("../models/email.model.js"),
        import("../models/webhook-event.model.js"),
        import("../services/account.service.js"),
        import("../config/auth.js"),
        import("../models/audit-log.model.js"),
        import("../models/supplier.model.js"),
        import("../models/purchase-order.model.js"),
        import("../models/product-alias.model.js"),
        import("../models/verification-submission.model.js"),
      ]);


    const tenantId = new Types.ObjectId();
    const otherTenantId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const otherUserId = new Types.ObjectId();
    const ownerEmail = "owner@example.com";

    await tenantModel.collection.insertMany([
      { _id: tenantId, name: "Delete me", owner: userId },
      { _id: otherTenantId, name: "Keep me", owner: otherUserId },
    ]);

    // One row of every tenant-scoped collection, in the shape the deletion
    // filters expect (some use `tenant`, some `organizationId`).
    const tenantScoped = [
      storeModel,
      productModel,
      stockTransferModel,
      StockAdjustment,
      customerModel,
      invoiceModel,
      paymentModel,
      LocationActivity,
      notificationModel,
      AuditLog,
      supplierModel,
      purchaseOrderModel,
      productAliasModel,
      verificationSubmissionModel,
      WebhookEvent,
    ];
    for (const model of tenantScoped) {
      // Unique values per row: invoices index tokenHash and payments index
      // reference, and a second document with a missing value collides as null.
      for (const tenant of [tenantId, otherTenantId]) {
        await model.collection.insertOne({
          tenantId: tenant,
          tokenHash: new Types.ObjectId().toString(),
          reference: new Types.ObjectId().toString(),
        });
      }
    }
    await subscriptionModel.collection.insertOne({ tenant: tenantId });
    await subscriptionPaymentModel.collection.insertOne({ tenant: tenantId });
    await invitationModel.collection.insertOne({
      organizationId: tenantId,
      email: "invitee@example.com",
    });
    await EmailQueue.collection.insertOne({ to: ownerEmail });
    await EmailQueue.collection.insertOne({
      to: "customer@example.com",
      tenantId,
    });

    // Better Auth rows, stored as ObjectIds exactly like the adapter does.
    await authDb.collection("user").insertMany([
      { _id: userId, email: ownerEmail },
      { _id: otherUserId, email: "other@example.com" },
    ]);
    await authDb.collection("account").insertOne({ userId });
    await authDb.collection("session").insertOne({ userId });
    await authDb.collection("member").insertOne({
      userId,
      organizationId: tenantId,
    });
    await authDb.collection("organization").insertOne({ _id: tenantId });

    const result = await deleteTenantData(tenantId);
    assert.equal(result.deletedUsers, 1);

    // Every tenant-scoped collection is empty for the deleted business...
    for (const model of tenantScoped) {
      assert.equal(
        await model.collection.countDocuments({ tenantId }),
        0,
        `${model.collection.name} still has rows`,
      );
      // ...and untouched for the other one.
      assert.equal(
        await model.collection.countDocuments({ tenantId: otherTenantId }),
        1,
        `${model.collection.name} deleted another tenant's row`,
      );
    }
    assert.equal(
      await subscriptionModel.collection.countDocuments({ tenant: tenantId }),
      0,
    );
    assert.equal(
      await subscriptionPaymentModel.collection.countDocuments({
        tenant: tenantId,
      }),
      0,
    );
    assert.equal(
      await invitationModel.collection.countDocuments({
        organizationId: tenantId,
      }),
      0,
    );
    assert.equal(await EmailQueue.collection.countDocuments({ to: ownerEmail }), 0);
    assert.equal(
      await EmailQueue.collection.countDocuments({ tenantId }),
      0,
      "queued mail addressed to a customer survived tenant deletion",
    );

    // Auth rows for the deleted user are gone; the other user stays.
    for (const [collection, filter] of [
      ["account", { userId }],
      ["session", { userId }],
      ["member", { userId }],
      ["user", { _id: userId }],
      ["organization", { _id: tenantId }],
    ] as const) {
      assert.equal(
        await authDb.collection(collection).countDocuments(filter),
        0,
        `auth collection ${collection} still has rows`,
      );
    }
    assert.equal(await authDb.collection("user").countDocuments({ _id: otherUserId }), 1);
  } catch (error) {
    // Print the real failure before cleanup: a stuck client would otherwise
    // hide node:test's diagnostic.
    console.error("TEST ERROR:", error);
    throw error;
  } finally {
    await db.close();
  }
});
