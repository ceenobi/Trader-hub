import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * A lost chargeback (or a refund) must reopen exactly the invoices the payment
 * had paid, using its stored allocations - and must never push a balance below
 * zero or touch a void bill.
 */
test("reversing a payment reopens the invoices it paid, by its allocations", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [{ default: invoiceModel }, { default: paymentModel }, { reversePaymentAcrossInvoices }] =
      await Promise.all([
        import("../models/invoice.model.js"),
        import("../models/payment.model.js"),
        import("../services/payment-reversal.service.js"),
      ]);

    const tenantId = new Types.ObjectId();
    const customerId = new Types.ObjectId();
    const storeId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const productId = new Types.ObjectId();

    const makeInvoice = (number: string, totalKobo: number, amountPaidKobo: number) =>
      invoiceModel.create({
        tenantId,
        customerId,
        storeId,
        number,
        tokenHash: `${number}-${new Types.ObjectId().toString()}`,
        createdBy: userId,
        customerSnapshot: { name: "Test Customer", phone: "+2348000000000" },
        items: [
          {
            productId,
            name: "Test item",
            quantity: 1,
            catalogueUnitPriceKobo: totalKobo,
            unitPriceKobo: totalKobo,
            lineTotalKobo: totalKobo,
          },
        ],
        subtotalKobo: totalKobo,
        totalKobo,
        amountPaidKobo,
        balanceKobo: totalKobo - amountPaidKobo,
        status: amountPaidKobo >= totalKobo ? "paid" : "partial",
      });

    const first = await makeInvoice("INV-T1", 100_000, 60_000);
    const second = await makeInvoice("INV-T2", 50_000, 40_000);

    // The payment settled ₦600 on the first bill and ₦400 on the second; the
    // ₦1,000 payment is what the bank takes back.
    const payment = await paymentModel.create({
      tenantId,
      invoiceId: first._id,
      customerId,
      provider: "paystack",
      reference: `REF-${new Types.ObjectId().toString()}`,
      amountKobo: 100_000,
      status: "succeeded",
      allocations: [
        { invoiceId: first._id.toString(), amountKobo: 60_000 },
        { invoiceId: second._id.toString(), amountKobo: 40_000 },
      ],
    });

    const result = await reversePaymentAcrossInvoices({
      payment,
      amountKobo: 100_000,
      eventType: "dispute",
      describe: (amount) => `Chargeback: ${amount} taken back`,
      now: new Date(),
    });

    assert.equal(result.reversedKobo, 100_000);

    const reopenedFirst = await invoiceModel.findById(first._id).lean();
    const reopenedSecond = await invoiceModel.findById(second._id).lean();
    assert.equal(reopenedFirst?.amountPaidKobo, 0);
    assert.equal(reopenedFirst?.balanceKobo, 100_000);
    assert.equal(reopenedFirst?.status, "sent");
    assert.equal(reopenedSecond?.amountPaidKobo, 0);
    assert.equal(reopenedSecond?.balanceKobo, 50_000);
    assert.ok(reopenedFirst?.events.some((event) => event.type === "dispute"));

    // A void bill has no balance to reopen: it is left alone.
    const voided = await makeInvoice("INV-T3", 20_000, 0);
    voided.status = "void";
    await voided.save();
    const voidPayment = await paymentModel.create({
      tenantId,
      invoiceId: voided._id,
      provider: "paystack",
      reference: `REF-${new Types.ObjectId().toString()}`,
      amountKobo: 20_000,
      status: "succeeded",
      allocations: [{ invoiceId: voided._id.toString(), amountKobo: 20_000 }],
    });
    const voidResult = await reversePaymentAcrossInvoices({
      payment: voidPayment,
      amountKobo: 20_000,
      eventType: "dispute",
      describe: () => "Chargeback",
      now: new Date(),
    });
    assert.equal(voidResult.reversedKobo, 0);
  } finally {
    await db.close();
  }
});
