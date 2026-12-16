import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";
import type { ProviderPaymentEvent } from "../types/subscription.js";

test("recording an offline payment is atomic across invoices and credit, and replays safely", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { recordInvoicePaymentService },
      { default: invoiceModel },
      { default: paymentModel },
      { default: customerModel },
      { default: auditLogModel },
      { default: notificationModel },
      fixtures,
    ] = await Promise.all([
      import("../services/invoice-payment.service.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("../models/customer.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/notification.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    const customer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
    });
    const storeId = new Types.ObjectId();
    const tenantId = tenant._id.toString();
    const userId = owner._id.toString();

    // Two open invoices for the same customer: ₦1,000 and ₦500.
    const first = await fixtures.makeInvoice({
      tenantId: tenant._id,
      customerId: customer._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 100_000,
      status: "sent",
    });
    const second = await fixtures.makeInvoice({
      tenantId: tenant._id,
      customerId: customer._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 50_000,
      status: "sent",
    });

    const result = await recordInvoicePaymentService(
      tenantId,
      userId,
      first._id.toString(),
      {
        amountKobo: 160_000,
        method: "cash",
        note: "Paid at the shop",
        idempotencyKey: "offline-key-12345678",
      },
    );
    assert.equal(result.success, true);
    if (!result.success) return;
    assert.equal(result.allocatedKobo, 150_000);
    assert.equal(result.surplusKobo, 10_000);

    const [freshFirst, freshSecond, freshCustomer, payment] = await Promise.all([
      invoiceModel.findById(first._id).lean(),
      invoiceModel.findById(second._id).lean(),
      customerModel.findById(customer._id).lean(),
      paymentModel.findOne({
        tenantId: tenant._id,
        idempotencyKey: "offline-key-12345678",
      }),
    ]);
    assert.ok(freshFirst && freshSecond && freshCustomer && payment);
    assert.equal(freshFirst.amountPaidKobo, 100_000);
    assert.equal(freshFirst.balanceKobo, 0);
    assert.equal(freshFirst.status, "paid");
    assert.ok(freshFirst.paidAt);
    assert.ok(freshFirst.events.some((event) => event.type === "payment"));
    assert.ok(freshFirst.events.some((event) => event.type === "paid"));
    assert.equal(freshSecond.status, "paid");
    assert.equal(freshSecond.amountPaidKobo, 50_000);
    assert.equal(freshCustomer.creditBalanceKobo, 10_000);
    assert.equal(payment.status, "succeeded");
    assert.ok(payment.paidAt);
    assert.deepEqual(
      payment.allocations.map((allocation) => [
        allocation.invoiceId,
        allocation.amountKobo,
      ]),
      [
        [first._id.toString(), 100_000],
        [second._id.toString(), 50_000],
      ],
    );
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "payment_recorded",
      }),
      1,
    );
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "payment_received",
      }),
      1,
    );

    // Replaying the same offline delivery returns the first result, with no
    // second payment, credit, audit row or notification.
    const replay = await recordInvoicePaymentService(
      tenantId,
      userId,
      first._id.toString(),
      {
        amountKobo: 160_000,
        method: "cash",
        idempotencyKey: "offline-key-12345678",
      },
    );
    assert.equal(replay.success, true);
    if (!replay.success) return;
    assert.equal(replay.allocatedKobo, 150_000);
    assert.equal(replay.surplusKobo, 10_000);
    assert.equal(
      await paymentModel.countDocuments({
        tenantId: tenant._id,
        idempotencyKey: "offline-key-12345678",
      }),
      1,
    );
    assert.equal(
      (await customerModel.findById(customer._id).lean())?.creditBalanceKobo,
      10_000,
    );
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "payment_recorded",
      }),
      1,
    );
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "payment_received",
      }),
      1,
    );

    // A payment for an invoice that is already paid is refused.
    const refused = await recordInvoicePaymentService(
      tenantId,
      userId,
      first._id.toString(),
      { amountKobo: 1_000, method: "cash" },
    );
    assert.equal(refused.success, false);

    // Two deliveries of the same saved payment at once: one payment row, one
    // credit, one set of side effects, and both callers see success.
    const third = await fixtures.makeInvoice({
      tenantId: tenant._id,
      customerId: customer._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 40_000,
      status: "sent",
    });
    const concurrent = await Promise.all([
      recordInvoicePaymentService(tenantId, userId, third._id.toString(), {
        amountKobo: 40_000,
        method: "manual",
        idempotencyKey: "offline-key-concurrent-1",
      }),
      recordInvoicePaymentService(tenantId, userId, third._id.toString(), {
        amountKobo: 40_000,
        method: "manual",
        idempotencyKey: "offline-key-concurrent-1",
      }),
    ]);
    assert.ok(concurrent.every((entry) => entry.success));
    assert.equal(
      await paymentModel.countDocuments({
        tenantId: tenant._id,
        idempotencyKey: "offline-key-concurrent-1",
      }),
      1,
    );
    const freshThird = await invoiceModel.findById(third._id).lean();
    assert.equal(freshThird?.amountPaidKobo, 40_000);
    assert.equal(freshThird?.status, "paid");
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "payment_recorded",
      }),
      2,
    );
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "payment_received",
      }),
      2,
    );
  } finally {
    await db.close();
  }
});

test("paystack invoice webhook applies a payment once, even when delivered twice together", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { processInvoicePaymentEvent },
      { default: invoiceModel },
      { default: paymentModel },
      { default: auditLogModel },
      { default: notificationModel },
      fixtures,
    ] = await Promise.all([
      import("../services/invoice-payment.service.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/notification.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    const storeId = new Types.ObjectId();
    const invoice = await fixtures.makeInvoice({
      tenantId: tenant._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 80_000,
      status: "sent",
    });
    const reference = `INVPAY-${invoice._id.toString()}-test`;
    await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: invoice._id,
      provider: "paystack",
      reference,
      amountKobo: 80_000,
      status: "pending",
    });

    const event: ProviderPaymentEvent = {
      type: "payment.succeeded",
      reference,
      amount: 80_000,
      currency: "NGN",
      paidAt: new Date(),
    };

    await Promise.all([
      processInvoicePaymentEvent(event),
      processInvoicePaymentEvent(event),
    ]);
    await processInvoicePaymentEvent(event);

    const [freshInvoice, payment] = await Promise.all([
      invoiceModel.findById(invoice._id).lean(),
      paymentModel.findOne({ reference }),
    ]);
    assert.ok(freshInvoice && payment);
    assert.equal(freshInvoice.amountPaidKobo, 80_000);
    assert.equal(freshInvoice.balanceKobo, 0);
    assert.equal(freshInvoice.status, "paid");
    assert.equal(payment.status, "succeeded");
    assert.equal(payment.channel, "paystack");
    assert.equal(payment.allocations.length, 1);
    assert.equal(payment.allocations[0]?.amountKobo, 80_000);
    assert.equal(payment.claimToken, undefined);
    assert.equal(payment.claimExpiresAt, undefined);
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "payment_recorded",
      }),
      1,
    );
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "payment_received",
      }),
      1,
    );

    // A webhook whose amount does not match the checkout changes nothing.
    const mismatchInvoice = await fixtures.makeInvoice({
      tenantId: tenant._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 30_000,
      status: "sent",
    });
    const mismatchReference = `INVPAY-${mismatchInvoice._id.toString()}-mismatch`;
    await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: mismatchInvoice._id,
      provider: "paystack",
      reference: mismatchReference,
      amountKobo: 30_000,
      status: "pending",
    });
    await processInvoicePaymentEvent({
      type: "payment.succeeded",
      reference: mismatchReference,
      amount: 20_000,
      currency: "NGN",
      paidAt: new Date(),
    });
    const [untouchedInvoice, stillPending] = await Promise.all([
      invoiceModel.findById(mismatchInvoice._id).lean(),
      paymentModel.findOne({ reference: mismatchReference }),
    ]);
    assert.equal(untouchedInvoice?.status, "sent");
    assert.equal(untouchedInvoice?.amountPaidKobo, 0);
    assert.equal(stillPending?.status, "pending");
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "payment_recorded",
      }),
      1,
    );
  } finally {
    await db.close();
  }
});
