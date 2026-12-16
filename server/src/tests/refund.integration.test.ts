import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

test("refunds claim against the payment, reopen invoices across partial refunds, and reject over-refunds", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { recordPaymentRefundService },
      { default: invoiceModel },
      { default: paymentModel },
      { default: auditLogModel },
      fixtures,
    ] = await Promise.all([
      import("../services/refund.service.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("../models/audit-log.model.js"),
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

    // One ₦1,000 payment settled ₦600 on the first bill and ₦400 on the second.
    const first = await fixtures.makeInvoice({
      tenantId: tenant._id,
      customerId: customer._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 100_000,
      amountPaidKobo: 60_000,
      status: "partial",
    });
    const second = await fixtures.makeInvoice({
      tenantId: tenant._id,
      customerId: customer._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 50_000,
      amountPaidKobo: 40_000,
      status: "partial",
    });
    const reference = `REF-${new Types.ObjectId().toString()}`;
    const payment = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: first._id,
      customerId: customer._id,
      provider: "cash",
      reference,
      amountKobo: 100_000,
      status: "succeeded",
      paidAt: new Date(),
      allocations: [
        { invoiceId: first._id.toString(), amountKobo: 60_000 },
        { invoiceId: second._id.toString(), amountKobo: 40_000 },
      ],
    });

    // First partial refund: ₦300 off the invoice the customer paid first.
    const firstRefund = await recordPaymentRefundService(
      tenantId,
      userId,
      payment._id.toString(),
      { amountKobo: 30_000, method: "bank-transfer", note: "Part refund" },
    );
    assert.equal(firstRefund.success, true);
    if (!firstRefund.success) return;
    assert.equal(firstRefund.refundedKobo, 30_000);
    assert.equal(firstRefund.refundableKobo, 70_000);
    assert.equal(firstRefund.invoice?.number, first.number);
    assert.equal(firstRefund.invoice?.status, "partial");
    assert.equal(firstRefund.invoice?.balanceKobo, 70_000);

    let [freshFirst, freshSecond, freshPayment] = await Promise.all([
      invoiceModel.findById(first._id).lean(),
      invoiceModel.findById(second._id).lean(),
      paymentModel.findById(payment._id).lean(),
    ]);
    assert.ok(freshFirst && freshSecond && freshPayment);
    assert.equal(freshFirst.amountPaidKobo, 30_000);
    assert.equal(freshFirst.balanceKobo, 70_000);
    assert.equal(freshFirst.status, "partial");
    assert.equal(freshSecond.amountPaidKobo, 40_000);
    assert.equal(freshSecond.status, "partial");
    assert.equal(freshPayment.refundedKobo, 30_000);
    assert.equal(freshPayment.refunds.length, 1);
    assert.equal(freshPayment.refunds[0]?.method, "bank-transfer");
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "refund_recorded",
      }),
      1,
    );

    // Second partial refund: ₦500 finishes the first bill and takes ₦200 off
    // the second, instead of reopening the first bill twice.
    const secondRefund = await recordPaymentRefundService(
      tenantId,
      userId,
      payment._id.toString(),
      { amountKobo: 50_000, method: "paystack" },
    );
    assert.equal(secondRefund.success, true);
    if (!secondRefund.success) return;
    assert.equal(secondRefund.refundedKobo, 80_000);
    assert.equal(secondRefund.refundableKobo, 20_000);

    [freshFirst, freshSecond, freshPayment] = await Promise.all([
      invoiceModel.findById(first._id).lean(),
      invoiceModel.findById(second._id).lean(),
      paymentModel.findById(payment._id).lean(),
    ]);
    assert.ok(freshFirst && freshSecond && freshPayment);
    assert.equal(freshFirst.amountPaidKobo, 0);
    assert.equal(freshFirst.balanceKobo, 100_000);
    assert.equal(freshFirst.status, "sent");
    assert.equal(freshFirst.paidAt, undefined);
    assert.equal(freshSecond.amountPaidKobo, 20_000);
    assert.equal(freshSecond.balanceKobo, 30_000);
    assert.equal(freshSecond.status, "partial");
    assert.equal(
      freshFirst.events.filter((event) => event.type === "refund").length,
      2,
    );
    assert.equal(
      freshSecond.events.filter((event) => event.type === "refund").length,
      1,
    );

    // Asking for more than is left changes nothing and writes no audit row.
    const tooMuch = await recordPaymentRefundService(
      tenantId,
      userId,
      payment._id.toString(),
      { amountKobo: 20_001, method: "cash" },
    );
    assert.equal(tooMuch.success, false);
    if (tooMuch.success) return;
    assert.equal(tooMuch.status, 409);
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "refund_recorded",
      }),
      2,
    );

    // Two taps at the same time cannot refund the last ₦200 twice.
    const [left, right] = await Promise.all([
      recordPaymentRefundService(tenantId, userId, payment._id.toString(), {
        amountKobo: 20_000,
        method: "cash",
      }),
      recordPaymentRefundService(tenantId, userId, payment._id.toString(), {
        amountKobo: 20_000,
        method: "cash",
      }),
    ]);
    assert.equal(
      [left.success, right.success].filter(Boolean).length,
      1,
      "only one of two concurrent refunds should succeed",
    );

    freshPayment = await paymentModel.findById(payment._id).lean();
    freshSecond = await invoiceModel.findById(second._id).lean();
    assert.ok(freshPayment && freshSecond);
    assert.equal(freshPayment.refundedKobo, 100_000);
    assert.equal(freshPayment.refunds.length, 3);
    assert.equal(freshSecond.amountPaidKobo, 0);
    assert.equal(freshSecond.balanceKobo, 50_000);
    assert.equal(freshSecond.status, "sent");
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "refund_recorded",
      }),
      3,
    );

    // A fully refunded payment cannot be refunded again.
    const exhausted = await recordPaymentRefundService(
      tenantId,
      userId,
      payment._id.toString(),
      { amountKobo: 1, method: "cash" },
    );
    assert.equal(exhausted.success, false);
    if (exhausted.success) return;
    assert.equal(exhausted.status, 409);

    // A reversed payment has nothing left to refund.
    const reversedPayment = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: first._id,
      provider: "paystack",
      reference: `REF-${new Types.ObjectId().toString()}`,
      amountKobo: 10_000,
      status: "reversed",
      dispute: {
        disputeId: `DSP-${new Types.ObjectId().toString()}`,
        status: "resolved",
        outcome: "lost",
        amountKobo: 10_000,
        openedAt: new Date(),
        resolvedAt: new Date(),
      },
    });
    const reversed = await recordPaymentRefundService(
      tenantId,
      userId,
      reversedPayment._id.toString(),
      { amountKobo: 1_000, method: "cash" },
    );
    assert.equal(reversed.success, false);
    if (reversed.success) return;
    assert.equal(reversed.status, 409);
  } finally {
    await db.close();
  }
});

test("a refund also takes back surplus that had been kept as customer credit", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { recordPaymentRefundService },
      { default: customerModel },
      { default: invoiceModel },
      { default: paymentModel },
      fixtures,
    ] = await Promise.all([
      import("../services/refund.service.js"),
      import("../models/customer.model.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    const customer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
    });
    await customerModel.updateOne(
      { _id: customer._id },
      { $set: { creditBalanceKobo: 15_000 } },
    );
    const storeId = new Types.ObjectId();
    const invoice = await fixtures.makeInvoice({
      tenantId: tenant._id,
      customerId: customer._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 80_000,
      amountPaidKobo: 80_000,
      status: "paid",
    });
    const payment = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: invoice._id,
      customerId: customer._id,
      provider: "manual",
      reference: `REF-${new Types.ObjectId().toString()}`,
      amountKobo: 100_000,
      status: "succeeded",
      paidAt: new Date(),
      // ₦800 went to the invoice and ₦200 became customer credit.
      allocations: [{ invoiceId: invoice._id.toString(), amountKobo: 80_000 }],
    });

    // Refund ₦900: the invoice reopens (₦800) and ₦100 comes off credit.
    const result = await recordPaymentRefundService(
      tenant._id.toString(),
      owner._id.toString(),
      payment._id.toString(),
      { amountKobo: 90_000, method: "bank-transfer" },
    );
    assert.equal(result.success, true);
    if (!result.success) return;

    const [freshInvoice, freshCustomer, freshPayment] = await Promise.all([
      invoiceModel.findById(invoice._id).lean(),
      customerModel.findById(customer._id).lean(),
      paymentModel.findById(payment._id).lean(),
    ]);
    assert.equal(freshInvoice?.amountPaidKobo, 0);
    assert.equal(freshInvoice?.balanceKobo, 80_000);
    assert.equal(freshInvoice?.status, "sent");
    assert.equal(freshCustomer?.creditBalanceKobo, 5_000);
    assert.equal(freshPayment?.refundedKobo, 90_000);
  } finally {
    await db.close();
  }
});
