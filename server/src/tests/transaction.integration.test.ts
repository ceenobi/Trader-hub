import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * Transactions are the guarantee that a money movement touches several
 * documents or none. These assertions need a real replica set because that is
 * where MongoDB's atomicity and write-conflict retries actually happen.
 */
test("transactions commit across collections, roll back on failure, and retry conflicts", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { runInTransaction, transactionsSupported, txOptions },
      { default: notificationModel },
      { default: paymentModel },
      { default: customerModel },
    ] = await Promise.all([
      import("../libs/transaction.js"),
      import("../models/notification.model.js"),
      import("../models/payment.model.js"),
      import("../models/customer.model.js"),
    ]);

    assert.equal(
      await transactionsSupported(),
      true,
      "integration tests must run against a replica-set MongoDB",
    );

    const tenantId = new Types.ObjectId();
    const invoiceId = new Types.ObjectId();

    // Two collections written inside one transaction both become visible.
    await runInTransaction(async (session) => {
      const options = session ? { session } : {};
      await notificationModel.create(
        [{ tenantId, type: "test", title: "committed" }],
        options,
      );
      await paymentModel.create(
        [
          {
            tenantId,
            invoiceId,
            provider: "cash",
            reference: `REF-${new Types.ObjectId().toString()}`,
            amountKobo: 5_000,
            status: "pending",
          },
        ],
        options,
      );
    });
    assert.equal(await notificationModel.countDocuments({ tenantId }), 1);
    assert.equal(await paymentModel.countDocuments({ tenantId }), 1);

    // A failure after writes rolls everything back.
    const rollbackTenant = new Types.ObjectId();
    await assert.rejects(
      () =>
        runInTransaction(async (session) => {
          const options = session ? { session } : {};
          await notificationModel.create(
            [{ tenantId: rollbackTenant, type: "test", title: "rolled back" }],
            options,
          );
          await paymentModel.create(
            [
              {
                tenantId: rollbackTenant,
                invoiceId,
                provider: "cash",
                reference: `REF-${new Types.ObjectId().toString()}`,
                amountKobo: 5_000,
                status: "pending",
              },
            ],
            options,
          );
          throw new Error("simulated crash");
        }),
      /simulated crash/,
    );
    assert.equal(
      await notificationModel.countDocuments({ tenantId: rollbackTenant }),
      0,
    );
    assert.equal(
      await paymentModel.countDocuments({ tenantId: rollbackTenant }),
      0,
    );

    // Concurrent read-modify-write on the same document: one transaction hits
    // a write conflict, retries, re-reads inside the session, and adds its
    // amount instead of overwriting the other one (lost update).
    const creditTenant = new Types.ObjectId();
    const customer = await customerModel.create({
      tenantId: creditTenant,
      name: "Credit Customer",
      phone: "+2348000000000",
      creditBalanceKobo: 0,
      createdBy: new Types.ObjectId(),
    });
    const addCredit = (amountKobo: number) =>
      runInTransaction(async (session) => {
        const fresh = await customerModel
          .findById(customer._id)
          .session(session ?? null);
        assert.ok(fresh);
        fresh.creditBalanceKobo += amountKobo;
        await fresh.save(txOptions(session));
      });
    await Promise.all([addCredit(10_000), addCredit(25_000)]);

    const settled = await customerModel.findById(customer._id).lean();
    assert.equal(settled?.creditBalanceKobo, 35_000);
  } finally {
    await db.close();
  }
});
