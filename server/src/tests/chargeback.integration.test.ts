import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";
import type { ProviderPaymentEvent } from "../types/subscription.js";

type DisputeUpdatedEvent = Extract<
  ProviderPaymentEvent,
  { type: "dispute.updated" }
>;

const lostEvent = ({
  reference,
  disputeId,
  amountKobo,
}: {
  reference: string;
  disputeId: string;
  amountKobo: number;
}): DisputeUpdatedEvent => ({
  type: "dispute.updated",
  stage: "resolved",
  disputeId,
  reference,
  status: "resolved",
  resolution: "merchant-accepted",
  transactionStatus: "reversed",
  amountKobo,
  refundAmountKobo: amountKobo,
  reason: "Not received",
  openedAt: new Date(),
  dueAt: new Date(Date.now() + 86_400_000),
});

test("a lost chargeback reverses the payment and invoice once, and the second loss in 90 days pauses online payments", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { processChargebackEvent },
      { default: invoiceModel },
      { default: paymentModel },
      { default: tenantModel },
      { default: auditLogModel },
      { default: notificationModel },
      fixtures,
    ] = await Promise.all([
      import("../services/chargeback.service.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("../models/tenant.model.js"),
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

    const firstInvoice = await fixtures.makeInvoice({
      tenantId: tenant._id,
      customerId: customer._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 100_000,
      amountPaidKobo: 100_000,
      status: "paid",
    });
    const firstReference = `INVPAY-${new Types.ObjectId().toString()}`;
    const firstPayment = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: firstInvoice._id,
      customerId: customer._id,
      provider: "paystack",
      reference: firstReference,
      amountKobo: 100_000,
      status: "succeeded",
      paidAt: new Date(),
      allocations: [
        { invoiceId: firstInvoice._id.toString(), amountKobo: 100_000 },
      ],
    });

    // Two overlapping deliveries of the same lost-dispute webhook: exactly
    // one reversal, one audit row, one owner notification, one loss counted.
    const firstLost = lostEvent({
      reference: firstReference,
      disputeId: "DSP-1",
      amountKobo: 100_000,
    });
    await Promise.all([
      processChargebackEvent(firstLost),
      processChargebackEvent(firstLost),
    ]);
    await processChargebackEvent(firstLost);

    let [freshFirstInvoice, freshFirstPayment, freshTenant] = await Promise.all([
      invoiceModel.findById(firstInvoice._id).lean(),
      paymentModel.findById(firstPayment._id).lean(),
      tenantModel.findById(tenant._id).lean(),
    ]);
    assert.ok(freshFirstInvoice && freshFirstPayment && freshTenant);
    assert.equal(freshFirstPayment.status, "reversed");
    assert.equal(freshFirstPayment.dispute?.outcome, "lost");
    assert.equal(freshFirstPayment.dispute?.disputeId, "DSP-1");
    assert.ok(freshFirstPayment.dispute?.resolvedAt);
    assert.equal(freshFirstInvoice.amountPaidKobo, 0);
    assert.equal(freshFirstInvoice.balanceKobo, 100_000);
    assert.equal(freshFirstInvoice.status, "sent");
    assert.equal(freshFirstInvoice.paidAt, undefined);
    assert.equal(
      freshFirstInvoice.events.filter((event) => event.type === "dispute")
        .length,
      1,
    );
    assert.equal(freshTenant.lostChargebackCount, 1);
    assert.equal(freshTenant.paymentsSuspendedAt, undefined);
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "payment_reversed",
      }),
      1,
    );
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "chargeback_lost",
      }),
      1,
    );

    // Second payment: opened first (no money moves), then lost.
    const secondInvoice = await fixtures.makeInvoice({
      tenantId: tenant._id,
      customerId: customer._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 60_000,
      amountPaidKobo: 60_000,
      status: "paid",
    });
    const secondReference = `INVPAY-${new Types.ObjectId().toString()}`;
    const secondPayment = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: secondInvoice._id,
      customerId: customer._id,
      provider: "paystack",
      reference: secondReference,
      amountKobo: 60_000,
      status: "succeeded",
      paidAt: new Date(),
      allocations: [
        { invoiceId: secondInvoice._id.toString(), amountKobo: 60_000 },
      ],
    });

    await processChargebackEvent({
      type: "dispute.updated",
      stage: "opened",
      disputeId: "DSP-2",
      reference: secondReference,
      status: "awaiting-merchant-feedback",
      transactionStatus: "success",
      amountKobo: 60_000,
      reason: "Not received",
      openedAt: new Date(),
    });
    let [stillPaidInvoice, pendingPayment] = await Promise.all([
      invoiceModel.findById(secondInvoice._id).lean(),
      paymentModel.findById(secondPayment._id).lean(),
    ]);
    assert.equal(stillPaidInvoice?.status, "paid");
    assert.equal(stillPaidInvoice?.amountPaidKobo, 60_000);
    assert.equal(pendingPayment?.status, "succeeded");
    assert.equal(pendingPayment?.dispute?.outcome, "pending");
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "chargeback_opened",
      }),
      1,
    );

    const secondLost = lostEvent({
      reference: secondReference,
      disputeId: "DSP-2",
      amountKobo: 60_000,
    });
    await Promise.all([
      processChargebackEvent(secondLost),
      processChargebackEvent(secondLost),
    ]);

    [freshFirstInvoice, stillPaidInvoice, freshTenant, pendingPayment] =
      await Promise.all([
        invoiceModel.findById(firstInvoice._id).lean(),
        invoiceModel.findById(secondInvoice._id).lean(),
        tenantModel.findById(tenant._id).lean(),
        paymentModel.findById(secondPayment._id).lean(),
      ]);
    assert.equal(stillPaidInvoice?.amountPaidKobo, 0);
    assert.equal(stillPaidInvoice?.balanceKobo, 60_000);
    assert.equal(stillPaidInvoice?.status, "sent");
    assert.equal(pendingPayment?.status, "reversed");
    assert.equal(pendingPayment?.dispute?.outcome, "lost");
    assert.equal(freshTenant?.lostChargebackCount, 2);
    assert.ok(freshTenant?.paymentsSuspendedAt);
    assert.equal(
      freshTenant?.paymentsSuspendedReason,
      "2 lost chargebacks in 90 days",
    );

    // A stale reminder after a lost dispute never walks it back.
    await processChargebackEvent({
      type: "dispute.updated",
      stage: "reminded",
      disputeId: "DSP-2",
      reference: secondReference,
      status: "awaiting-merchant-feedback",
      transactionStatus: "success",
      amountKobo: 60_000,
      openedAt: new Date(),
    });
    const afterStale = await paymentModel.findById(secondPayment._id).lean();
    assert.equal(afterStale?.status, "reversed");
    assert.equal(afterStale?.dispute?.outcome, "lost");

    const freshFirstInvoiceAfter = await invoiceModel
      .findById(firstInvoice._id)
      .lean();
    assert.equal(freshFirstInvoiceAfter?.amountPaidKobo, 0);
    assert.equal(
      freshFirstInvoiceAfter?.events.filter((event) => event.type === "dispute")
        .length,
      1,
    );

    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "payments_suspended",
      }),
      1,
    );
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "chargeback_lost",
      }),
      2,
    );
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "payment_reversed",
      }),
      2,
    );

    // A won dispute leaves the payment and invoice alone.
    const wonInvoice = await fixtures.makeInvoice({
      tenantId: tenant._id,
      customerId: customer._id,
      storeId,
      createdBy: owner._id,
      totalKobo: 25_000,
      amountPaidKobo: 25_000,
      status: "paid",
    });
    const wonReference = `INVPAY-${new Types.ObjectId().toString()}`;
    const wonPayment = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: wonInvoice._id,
      customerId: customer._id,
      provider: "paystack",
      reference: wonReference,
      amountKobo: 25_000,
      status: "succeeded",
      paidAt: new Date(),
      allocations: [
        { invoiceId: wonInvoice._id.toString(), amountKobo: 25_000 },
      ],
    });
    await processChargebackEvent({
      type: "dispute.updated",
      stage: "resolved",
      disputeId: "DSP-3",
      reference: wonReference,
      status: "resolved",
      resolution: "declined",
      transactionStatus: "success",
      amountKobo: 25_000,
      openedAt: new Date(),
    });
    const [wonInvoiceFresh, wonPaymentFresh, wonTenant] = await Promise.all([
      invoiceModel.findById(wonInvoice._id).lean(),
      paymentModel.findById(wonPayment._id).lean(),
      tenantModel.findById(tenant._id).lean(),
    ]);
    assert.equal(wonPaymentFresh?.status, "succeeded");
    assert.equal(wonPaymentFresh?.dispute?.outcome, "won");
    assert.equal(wonInvoiceFresh?.status, "paid");
    assert.equal(wonInvoiceFresh?.amountPaidKobo, 25_000);
    assert.equal(wonTenant?.lostChargebackCount, 2);
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "chargeback_won",
      }),
      1,
    );
  } finally {
    await db.close();
  }
});

test("a chargeback after a partial refund continues reversing where the refund stopped", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { recordPaymentRefundService },
      { processChargebackEvent },
      { default: invoiceModel },
      { default: paymentModel },
      { default: tenantModel },
      fixtures,
    ] = await Promise.all([
      import("../services/refund.service.js"),
      import("../services/chargeback.service.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("../models/tenant.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    const customer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
    });
    const storeId = new Types.ObjectId();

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
    const reference = `INVPAY-${new Types.ObjectId().toString()}`;
    const payment = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: first._id,
      customerId: customer._id,
      provider: "paystack",
      reference,
      amountKobo: 100_000,
      status: "succeeded",
      paidAt: new Date(),
      allocations: [
        { invoiceId: first._id.toString(), amountKobo: 60_000 },
        { invoiceId: second._id.toString(), amountKobo: 40_000 },
      ],
    });

    const refund = await recordPaymentRefundService(
      tenant._id.toString(),
      owner._id.toString(),
      payment._id.toString(),
      { amountKobo: 30_000, method: "paystack" },
    );
    assert.equal(refund.success, true);

    // The bank then takes the remaining ₦700 back.
    await processChargebackEvent(
      lostEvent({
        reference,
        disputeId: "DSP-REFUND-FIRST",
        amountKobo: 70_000,
      }),
    );

    const [reversedPayment, freshFirst, freshSecond, freshTenant] =
      await Promise.all([
        paymentModel.findById(payment._id).lean(),
        invoiceModel.findById(first._id).lean(),
        invoiceModel.findById(second._id).lean(),
        tenantModel.findById(tenant._id).lean(),
      ]);
    assert.equal(reversedPayment?.status, "reversed");
    assert.equal(reversedPayment?.refundedKobo, 30_000);
    assert.equal(freshFirst?.amountPaidKobo, 0);
    assert.equal(freshFirst?.balanceKobo, 100_000);
    assert.equal(freshFirst?.status, "sent");
    assert.equal(freshSecond?.amountPaidKobo, 0);
    assert.equal(freshSecond?.balanceKobo, 50_000);
    assert.equal(freshSecond?.status, "sent");
    assert.equal(freshTenant?.lostChargebackCount, 1);
  } finally {
    await db.close();
  }
});
