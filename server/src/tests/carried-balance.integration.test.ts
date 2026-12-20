import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * Carrying a previous balance moves the debt onto the new bill and closes the
 * older bills as carried forward. The same money must never appear twice in
 * customer balances, aging, invoice summaries, or the public statement.
 */
test("carried balances are counted once across balances, statements and payments", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createProductService },
      { createInvoiceService, listInvoicesService, voidInvoiceService },
      { createInvoiceSchema, recordInvoicePaymentSchema, recordRefundSchema },
      { getCustomerService, getReceivablesAgingService },
      { getPublicStatementService },
      { recordInvoicePaymentService },
      { recordPaymentRefundService },
      { createStatementToken },
      { renderStatementPage },
      { default: invoiceModel },
      { default: paymentModel },
      { default: productModel },
      { default: storeModel },
      { default: memberModel },
      fixtures,
    ] = await Promise.all([
      import("../services/product.service.js"),
      import("../services/invoice.service.js"),
      import("../libs/validations.js"),
      import("../services/customer.service.js"),
      import("../services/customer-statement.service.js"),
      import("../services/invoice-payment.service.js"),
      import("../services/refund.service.js"),
      import("../libs/customer-statement-token.js"),
      import("../libs/customer-statement.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("../models/product.model.js"),
      import("../models/store.model.js"),
      import("../models/member.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({
      owner: owner._id,
      name: "Carry Traders",
    });
    await memberModel.collection.insertOne({
      organizationId: tenant._id,
      userId: owner._id,
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });
    const tenantId = tenant._id.toString();
    const userId = owner._id.toString();

    const store = await storeModel.create({
      tenantId: tenant._id,
      owner: owner._id,
      businessName: "Carry Traders",
      category: ["provision"],
      address: "1 Test Road",
      store: { shop: "shop", location: "Main", landmark: "Near" },
      isDefault: true,
    });
    const created = await createProductService(
      tenantId,
      {
        name: "Rice",
        category: "foodstuff",
        sellingUnit: "bag",
        prices: { retailPriceKobo: 50_000 },
        priceBreaks: [],
        stockByLocation: [{ storeId: store._id.toString(), quantity: 20 }],
      },
      true,
      userId,
    );
    assert.equal(created.success, true, JSON.stringify(created));
    if (!created.success) return;
    const productId = created.product._id.toString();

    const customer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Ada Buyer",
    });
    const customerId = customer._id.toString();

    const issue = async (quantity: number, carryPreviousBalance: boolean) => {
      const result = await createInvoiceService(
        tenantId,
        userId,
        "owner",
        createInvoiceSchema.parse({
          customerId,
          storeId: store._id.toString(),
          items: [{ productId, quantity }],
          carryPreviousBalance,
          overrideCreditLimit: false,
        }),
      );
      assert.equal(result.success, true, JSON.stringify(result));
      if (!result.success) throw new Error("invoice create failed");
      return result.invoice;
    };

    const pay = async (invoiceId: string, amountKobo: number) => {
      const result = await recordInvoicePaymentService(
        tenantId,
        userId,
        invoiceId,
        recordInvoicePaymentSchema.parse({ amountKobo, method: "cash" }),
      );
      assert.equal(result.success, true, JSON.stringify(result));
      if (!result.success) throw new Error("payment failed");
      return result;
    };

    const statementFor = async () => {
      const statement = await getPublicStatementService(
        customerId,
        createStatementToken(customerId, 0),
      );
      assert.ok(statement);
      return { statement, html: renderStatementPage(statement) };
    };

    // Old bill: ₦1,000, part paid ₦400 → ₦600 still owed.
    const oldBill = await issue(2, false);
    assert.equal(oldBill.totalKobo, 100_000);
    await pay(oldBill._id, 40_000);

    // New bill: ₦500 of goods plus the ₦600 carried balance = ₦1,100.
    const combined = await issue(1, true);
    assert.equal(combined.carriedBalanceKobo, 60_000);
    assert.equal(combined.totalKobo, 110_000);
    assert.equal(combined.balanceKobo, 110_000);

    const closedOld = await invoiceModel.findById(oldBill._id).lean();
    assert.ok(closedOld);
    assert.equal(closedOld.status, "carried");
    assert.equal(closedOld.carriedOutKobo, 60_000);
    assert.equal(closedOld.balanceKobo, 0);
    assert.ok(closedOld.events.some((event) => event.type === "carried"));

    // Every aggregate sees ₦1,500 billed, ₦400 paid, ₦1,100 owed once.
    const customerDetail = await getCustomerService(tenantId, customerId);
    assert.equal(customerDetail.success, true);
    if (!customerDetail.success) return;
    assert.equal(customerDetail.customer.balanceKobo, 110_000);
    assert.equal(customerDetail.customer.openInvoices, 1);

    const aging = await getReceivablesAgingService(tenantId);
    assert.equal(aging.totals.totalKobo, 110_000);

    const listed = await listInvoicesService(tenantId, {
      page: 1,
      limit: 20,
    });
    assert.equal(listed.summary.totalBilledKobo, 150_000);
    assert.equal(listed.summary.totalCollectedKobo, 40_000);
    assert.equal(listed.summary.openInvoices, 1);

    const { statement, html } = await statementFor();
    assert.equal(statement.summary.totalBills, 2);
    assert.equal(statement.summary.billedKobo, 150_000);
    assert.equal(statement.summary.paidKobo, 40_000);
    assert.equal(statement.summary.outstandingKobo, 110_000);
    assert.match(html, /₦1,500/);
    assert.match(html, /₦1,100/);
    assert.match(html, /Carried forward/);

    // The old bill cannot be voided on its own; the combined bill owns the debt.
    const blockedVoid = await voidInvoiceService(
      tenantId,
      userId,
      oldBill._id,
    );
    assert.equal(blockedVoid.success, false);

    // One payment on the combined bill settles everything without a phantom
    // carried balance left behind.
    await pay(combined._id, 110_000);
    const paidCombined = await invoiceModel.findById(combined._id).lean();
    assert.ok(paidCombined);
    assert.equal(paidCombined.status, "paid");
    assert.equal(paidCombined.balanceKobo, 0);
    const stillClosedOld = await invoiceModel.findById(oldBill._id).lean();
    assert.equal(stillClosedOld?.status, "carried");
    assert.equal(stillClosedOld?.balanceKobo, 0);

    const afterPay = await statementFor();
    assert.equal(afterPay.statement.summary.billedKobo, 150_000);
    assert.equal(afterPay.statement.summary.paidKobo, 150_000);
    assert.equal(afterPay.statement.summary.outstandingKobo, 0);

    // A reversed payment on the closed old bill reopens only the part that was
    // actually paid there; the carried part stays on the newer bill.
    const oldPayment = await paymentModel
      .findOne({ tenantId: tenant._id, invoiceId: oldBill._id, status: "succeeded" })
      .lean();
    assert.ok(oldPayment);
    const refunded = await recordPaymentRefundService(
      tenantId,
      userId,
      oldPayment._id.toString(),
      recordRefundSchema.parse({ amountKobo: 40_000, method: "cash" }),
    );
    assert.equal(refunded.success, true, JSON.stringify(refunded));

    const reopenedOld = await invoiceModel.findById(oldBill._id).lean();
    assert.ok(reopenedOld);
    assert.equal(reopenedOld.status, "sent");
    assert.equal(reopenedOld.amountPaidKobo, 0);
    assert.equal(reopenedOld.carriedOutKobo, 60_000);
    assert.equal(reopenedOld.balanceKobo, 40_000);
    const afterRefund = await statementFor();
    assert.equal(afterRefund.statement.summary.billedKobo, 150_000);
    assert.equal(afterRefund.statement.summary.paidKobo, 110_000);
    assert.equal(afterRefund.statement.summary.outstandingKobo, 40_000);

    // A refund-reopened source still has part of its balance carried out, so
    // it cannot be voided on its own (that would cancel a bill whose carried
    // part is still charged on the newer bill). Stock stays deducted too.
    const stockBeforeBlockedVoid = (
      await productModel.findById(productId).select("quantityInStock").lean()
    )?.quantityInStock;
    const blockedReopenedVoid = await voidInvoiceService(
      tenantId,
      userId,
      oldBill._id,
    );
    assert.equal(blockedReopenedVoid.success, false);
    if (!blockedReopenedVoid.success) {
      assert.equal(blockedReopenedVoid.status, 409);
    }
    const stockAfterBlockedVoid = (
      await productModel.findById(productId).select("quantityInStock").lean()
    )?.quantityInStock;
    assert.equal(stockAfterBlockedVoid, stockBeforeBlockedVoid);
    const stillReopened = await invoiceModel.findById(oldBill._id).lean();
    assert.equal(stillReopened?.status, "sent");

    // Cancelling a combined bill restores the older bill instead of losing debt.
    const restoreCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Restore Buyer",
    });
    const restoreId = restoreCustomer._id.toString();
    const restoreIssue = async (quantity: number, carry: boolean) => {
      const result = await createInvoiceService(
        tenantId,
        userId,
        "owner",
        createInvoiceSchema.parse({
          customerId: restoreId,
          storeId: store._id.toString(),
          items: [{ productId, quantity }],
          carryPreviousBalance: carry,
          overrideCreditLimit: false,
        }),
      );
      assert.equal(result.success, true, JSON.stringify(result));
      if (!result.success) throw new Error("invoice create failed");
      return result.invoice;
    };
    const source = await restoreIssue(1, false);
    const replacement = await restoreIssue(1, true);
    assert.equal(replacement.carriedBalanceKobo, 50_000);
    assert.equal(replacement.totalKobo, 100_000);

    const voided = await voidInvoiceService(
      tenantId,
      userId,
      replacement._id,
    );
    assert.equal(voided.success, true);
    const restoredSource = await invoiceModel.findById(source._id).lean();
    assert.ok(restoredSource);
    assert.equal(restoredSource.status, "sent");
    assert.equal(restoredSource.carriedOutKobo, 0);
    assert.equal(restoredSource.balanceKobo, 50_000);
    assert.ok(restoredSource.events.some((event) => event.type === "carried_back"));

    const restoreDetail = await getCustomerService(tenantId, restoreId);
    assert.equal(restoreDetail.success, true);
    if (!restoreDetail.success) return;
    assert.equal(restoreDetail.customer.balanceKobo, 50_000);

    const restoreStatement = await getPublicStatementService(
      restoreId,
      createStatementToken(restoreId, 0),
    );
    assert.ok(restoreStatement);
    assert.equal(restoreStatement.summary.billedKobo, 50_000);
    assert.equal(restoreStatement.summary.outstandingKobo, 50_000);
    assert.equal(
      await invoiceModel.countDocuments({
        tenantId: tenant._id,
        status: "void",
      }),
      1,
    );
    assert.ok(Types.ObjectId.isValid(customerId));
  } finally {
    await db.close();
  }
});

/**
 * Legacy rows (created before carries were consolidated) must be reconciled
 * without resurrecting cancelled bills, losing overpayments, or leaving newer
 * bills charging debt that no longer exists.
 */
test("carried-balance migration skips cancelled/draft bills, credits overpayments, and cascades to newer bills", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { runCarriedBalanceMigration },
      { recordPaymentRefundService },
      { recordRefundSchema },
      { default: invoiceModel },
      { default: customerModel },
      { default: paymentModel },
      { default: storeModel },
      { default: memberModel },
      fixtures,
    ] = await Promise.all([
      import("../scripts/migrate-carried-balances.js"),
      import("../services/refund.service.js"),
      import("../libs/validations.js"),
      import("../models/invoice.model.js"),
      import("../models/customer.model.js"),
      import("../models/payment.model.js"),
      import("../models/store.model.js"),
      import("../models/member.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({
      owner: owner._id,
      name: "Legacy Carry Traders",
    });
    const tenantId = tenant._id.toString();
    const userId = owner._id.toString();
    await memberModel.collection.insertOne({
      organizationId: tenant._id,
      userId: owner._id,
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });
    const store = await storeModel.create({
      tenantId: tenant._id,
      owner: owner._id,
      businessName: "Legacy Carry Traders",
      category: ["provision"],
      address: "1 Test Road",
      store: { shop: "shop", location: "Main", landmark: "Near" },
      isDefault: true,
    });

    const baseTime = new Date("2026-01-01T09:00:00.000Z").getTime();
    let minute = 0;
    let numberSeq = 0;
    const nextTime = () => new Date(baseTime + minute++ * 60_000);

    const makeLegacy = async ({
      customerId,
      subtotalKobo,
      carriedBalanceKobo = 0,
      totalKobo,
      amountPaidKobo = 0,
      carriedOutKobo = 0,
      carriedFrom = [],
      status,
      createdAt,
    }: {
      customerId: Types.ObjectId;
      subtotalKobo: number;
      carriedBalanceKobo?: number;
      totalKobo: number;
      amountPaidKobo?: number;
      carriedOutKobo?: number;
      carriedFrom?: Array<{ invoiceId: Types.ObjectId; amountKobo: number }>;
      status: "draft" | "sent" | "partial" | "paid" | "void" | "carried";
      createdAt: Date;
    }) => {
      numberSeq += 1;
      return invoiceModel.create({
        tenantId: tenant._id,
        customerId,
        customerSnapshot: { name: "Legacy Buyer", phone: "+2348000000000" },
        storeId: store._id,
        number: `INV-LEGACY-${numberSeq}`,
        tokenHash: `legacy-${randomUUID()}`,
        tokenVersion: 0,
        items: [
          {
            productId: new Types.ObjectId(),
            name: "Legacy item",
            quantity: 1,
            catalogueUnitPriceKobo: subtotalKobo,
            unitPriceKobo: subtotalKobo,
            lineTotalKobo: subtotalKobo,
          },
        ],
        subtotalKobo,
        carriedBalanceKobo,
        carriedOutKobo,
        carriedFrom,
        discountKobo: 0,
        totalKobo,
        amountPaidKobo,
        balanceKobo: Math.max(
          0,
          totalKobo - amountPaidKobo - carriedOutKobo,
        ),
        status,
        createdBy: owner._id,
        events: [],
        createdAt,
      });
    };

    // 1. Cancelled and draft legacy bills are left untouched, and their older
    //    open bills are not closed into them.
    const voidCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Void Buyer",
    });
    const voidSource = await makeLegacy({
      customerId: voidCustomer._id,
      subtotalKobo: 30_000,
      totalKobo: 30_000,
      status: "sent",
      createdAt: nextTime(),
    });
    const voidLegacy = await makeLegacy({
      customerId: voidCustomer._id,
      subtotalKobo: 50_000,
      carriedBalanceKobo: 30_000,
      totalKobo: 80_000,
      status: "void",
      createdAt: nextTime(),
    });

    const draftCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Draft Buyer",
    });
    const draftSource = await makeLegacy({
      customerId: draftCustomer._id,
      subtotalKobo: 20_000,
      totalKobo: 20_000,
      status: "sent",
      createdAt: nextTime(),
    });
    const draftLegacy = await makeLegacy({
      customerId: draftCustomer._id,
      subtotalKobo: 40_000,
      carriedBalanceKobo: 20_000,
      totalKobo: 60_000,
      status: "draft",
      createdAt: nextTime(),
    });

    // 2. Overpayment: the older bill was paid off after the legacy carry, so
    //    the legacy bill's total shrinks below what the customer already paid.
    const overpayCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Overpay Buyer",
    });
    await makeLegacy({
      customerId: overpayCustomer._id,
      subtotalKobo: 100_000,
      totalKobo: 100_000,
      amountPaidKobo: 100_000,
      status: "paid",
      createdAt: nextTime(),
    });
    const overpaidLegacy = await makeLegacy({
      customerId: overpayCustomer._id,
      subtotalKobo: 50_000,
      carriedBalanceKobo: 100_000,
      totalKobo: 150_000,
      amountPaidKobo: 150_000,
      status: "paid",
      createdAt: nextTime(),
    });
    const overpayPayment = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: overpaidLegacy._id,
      customerId: overpayCustomer._id,
      provider: "cash",
      reference: `LEGACY-PAY-${randomUUID()}`,
      amountKobo: 150_000,
      status: "succeeded",
      allocations: [
        { invoiceId: overpaidLegacy._id.toString(), amountKobo: 150_000 },
      ],
      refundedKobo: 0,
      recordedBy: owner._id,
    });

    // 3. Legacy bill already carried into a newer consolidated bill: the older
    //    source was paid down, so the newer bill's carried entry must shrink.
    const chainCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Chain Buyer",
    });
    const chainSource = await makeLegacy({
      customerId: chainCustomer._id,
      subtotalKobo: 100_000,
      totalKobo: 100_000,
      amountPaidKobo: 40_000,
      status: "partial",
      createdAt: nextTime(),
    });
    const legacyCarried = await makeLegacy({
      customerId: chainCustomer._id,
      subtotalKobo: 50_000,
      carriedBalanceKobo: 100_000,
      totalKobo: 150_000,
      carriedOutKobo: 150_000,
      status: "carried",
      createdAt: nextTime(),
    });
    const newerBill = await makeLegacy({
      customerId: chainCustomer._id,
      subtotalKobo: 20_000,
      carriedBalanceKobo: 150_000,
      totalKobo: 170_000,
      carriedFrom: [{ invoiceId: legacyCarried._id, amountKobo: 150_000 }],
      status: "sent",
      createdAt: nextTime(),
    });

    const summary = await runCarriedBalanceMigration();
    assert.equal(summary.reconciled, 2, JSON.stringify(summary));
    assert.equal(summary.skipped, 2);

    const [voidLegacyAfter, voidSourceAfter, draftLegacyAfter, draftSourceAfter] =
      await Promise.all([
        invoiceModel.findById(voidLegacy._id).lean(),
        invoiceModel.findById(voidSource._id).lean(),
        invoiceModel.findById(draftLegacy._id).lean(),
        invoiceModel.findById(draftSource._id).lean(),
      ]);
    assert.equal(voidLegacyAfter?.status, "void");
    assert.equal(voidLegacyAfter?.totalKobo, 80_000);
    assert.equal(voidLegacyAfter?.carriedBalanceKobo, 30_000);
    assert.equal((voidLegacyAfter?.carriedFrom ?? []).length, 0);
    assert.equal(voidSourceAfter?.status, "sent");
    assert.equal(voidSourceAfter?.balanceKobo, 30_000);
    assert.equal(draftLegacyAfter?.status, "draft");
    assert.equal(draftLegacyAfter?.totalKobo, 60_000);
    assert.equal(draftLegacyAfter?.carriedBalanceKobo, 20_000);
    assert.equal(draftSourceAfter?.status, "sent");
    assert.equal(draftSourceAfter?.balanceKobo, 20_000);

    const overpaidAfter = await invoiceModel.findById(overpaidLegacy._id).lean();
    assert.ok(overpaidAfter);
    assert.equal(overpaidAfter.totalKobo, 50_000);
    assert.equal(overpaidAfter.carriedBalanceKobo, 0);
    assert.equal(overpaidAfter.amountPaidKobo, 50_000);
    assert.equal(overpaidAfter.balanceKobo, 0);
    assert.equal(overpaidAfter.status, "paid");
    assert.ok(overpaidAfter.events.some((event) => event.amountKobo === 100_000));
    const overpayCustomerAfter = await customerModel
      .findById(overpayCustomer._id)
      .lean();
    assert.equal(overpayCustomerAfter?.creditBalanceKobo, 100_000);

    // The payment allocation shrank with the invoice so a later refund takes
    // the moved ₦1,000 off credit instead of leaving it behind.
    const overpayPaymentAfter = await paymentModel
      .findById(overpayPayment._id)
      .lean();
    assert.equal(overpayPaymentAfter?.allocations?.[0]?.amountKobo, 50_000);
    const refunded = await recordPaymentRefundService(
      tenantId,
      userId,
      overpayPayment._id.toString(),
      recordRefundSchema.parse({ amountKobo: 150_000, method: "cash" }),
    );
    assert.equal(refunded.success, true, JSON.stringify(refunded));
    const overpaidAfterRefund = await invoiceModel
      .findById(overpaidLegacy._id)
      .lean();
    assert.equal(overpaidAfterRefund?.amountPaidKobo, 0);
    assert.equal(overpaidAfterRefund?.balanceKobo, 50_000);
    assert.equal(overpaidAfterRefund?.status, "sent");
    const overpayCustomerAfterRefund = await customerModel
      .findById(overpayCustomer._id)
      .lean();
    assert.equal(overpayCustomerAfterRefund?.creditBalanceKobo, 0);

    const [chainSourceAfter, legacyCarriedAfter, newerBillAfter] =
      await Promise.all([
        invoiceModel.findById(chainSource._id).lean(),
        invoiceModel.findById(legacyCarried._id).lean(),
        invoiceModel.findById(newerBill._id).lean(),
      ]);
    assert.ok(chainSourceAfter);
    assert.equal(chainSourceAfter.status, "carried");
    assert.equal(chainSourceAfter.carriedOutKobo, 60_000);
    assert.equal(chainSourceAfter.balanceKobo, 0);
    assert.ok(chainSourceAfter.events.some((event) => event.type === "carried"));

    assert.ok(legacyCarriedAfter);
    assert.equal(legacyCarriedAfter.totalKobo, 110_000);
    assert.equal(legacyCarriedAfter.carriedBalanceKobo, 60_000);
    assert.equal(legacyCarriedAfter.carriedOutKobo, 110_000);
    assert.equal(legacyCarriedAfter.status, "carried");
    assert.equal((legacyCarriedAfter.carriedFrom ?? []).length, 1);

    assert.ok(newerBillAfter);
    assert.equal(newerBillAfter.totalKobo, 130_000);
    assert.equal(newerBillAfter.carriedBalanceKobo, 110_000);
    assert.equal(newerBillAfter.carriedFrom?.[0]?.amountKobo, 110_000);
    assert.equal(newerBillAfter.balanceKobo, 130_000);
    assert.equal(newerBillAfter.status, "sent");

    // Idempotent: a second run finds nothing left to reconcile.
    const secondRun = await runCarriedBalanceMigration();
    assert.equal(secondRun.reconciled, 0);

    // Dry run reports the work without writing.
    const dryCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Dry Buyer",
    });
    await makeLegacy({
      customerId: dryCustomer._id,
      subtotalKobo: 10_000,
      totalKobo: 10_000,
      status: "sent",
      createdAt: nextTime(),
    });
    const dryLegacy = await makeLegacy({
      customerId: dryCustomer._id,
      subtotalKobo: 20_000,
      carriedBalanceKobo: 20_000,
      totalKobo: 40_000,
      amountPaidKobo: 40_000,
      status: "paid",
      createdAt: nextTime(),
    });

    const dryChainCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Dry Chain Buyer",
    });
    const drySource = await makeLegacy({
      customerId: dryChainCustomer._id,
      subtotalKobo: 10_000,
      totalKobo: 10_000,
      status: "sent",
      createdAt: nextTime(),
    });
    const dryCarried = await makeLegacy({
      customerId: dryChainCustomer._id,
      subtotalKobo: 20_000,
      carriedBalanceKobo: 20_000,
      totalKobo: 40_000,
      carriedOutKobo: 40_000,
      status: "carried",
      createdAt: nextTime(),
    });
    const dryNewer = await makeLegacy({
      customerId: dryChainCustomer._id,
      subtotalKobo: 5_000,
      carriedBalanceKobo: 40_000,
      totalKobo: 45_000,
      carriedFrom: [{ invoiceId: dryCarried._id, amountKobo: 40_000 }],
      status: "sent",
      createdAt: nextTime(),
    });

    // Two legacy carried bills for one customer: the second should preview the
    // state the first leaves behind, exactly as the real run does.
    const dryMultiCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Dry Multi Buyer",
    });
    const dryMultiSource = await makeLegacy({
      customerId: dryMultiCustomer._id,
      subtotalKobo: 10_000,
      totalKobo: 10_000,
      status: "sent",
      createdAt: nextTime(),
    });
    const dryMultiFirst = await makeLegacy({
      customerId: dryMultiCustomer._id,
      subtotalKobo: 5_000,
      carriedBalanceKobo: 10_000,
      totalKobo: 15_000,
      status: "sent",
      createdAt: nextTime(),
    });
    const dryMultiSecond = await makeLegacy({
      customerId: dryMultiCustomer._id,
      subtotalKobo: 5_000,
      carriedBalanceKobo: 25_000,
      totalKobo: 30_000,
      status: "sent",
      createdAt: nextTime(),
    });

    const dryRunSummary = await runCarriedBalanceMigration({ dryRun: true });
    assert.equal(dryRunSummary.reconciled, 4);
    assert.equal(dryRunSummary.creditedKobo, 10_000);
    const dryCreditResult = dryRunSummary.results.find(
      (result) => result.number === dryLegacy.number,
    );
    assert.equal(dryCreditResult?.creditedKobo, 10_000);
    const dryCascadeResult = dryRunSummary.results.find(
      (result) => result.number === dryCarried.number,
    );
    assert.deepEqual(dryCascadeResult?.cascadedTo, [dryNewer.number]);
    const dryMultiFirstResult = dryRunSummary.results.find(
      (result) => result.number === dryMultiFirst.number,
    );
    assert.equal(dryMultiFirstResult?.newTotalKobo, 15_000);
    assert.deepEqual(
      dryMultiFirstResult?.sources.map((source) => source.number),
      [dryMultiSource.number],
    );
    const dryMultiSecondResult = dryRunSummary.results.find(
      (result) => result.number === dryMultiSecond.number,
    );
    assert.equal(dryMultiSecondResult?.newTotalKobo, 20_000);
    assert.deepEqual(
      dryMultiSecondResult?.sources.map((source) => source.number),
      [dryMultiFirst.number],
    );

    // Nothing was written by the dry run.
    const dryLegacyAfter = await invoiceModel.findById(dryLegacy._id).lean();
    assert.equal(dryLegacyAfter?.totalKobo, 40_000);
    assert.equal(dryLegacyAfter?.amountPaidKobo, 40_000);
    const drySourceAfter = await invoiceModel.findById(drySource._id).lean();
    assert.equal(drySourceAfter?.status, "sent");
    assert.equal(drySourceAfter?.balanceKobo, 10_000);
    const dryNewerAfter = await invoiceModel.findById(dryNewer._id).lean();
    assert.equal(dryNewerAfter?.totalKobo, 45_000);
    assert.equal(dryNewerAfter?.carriedBalanceKobo, 40_000);
    const dryMultiSecondAfterDry = await invoiceModel
      .findById(dryMultiSecond._id)
      .lean();
    assert.equal(dryMultiSecondAfterDry?.totalKobo, 30_000);
    assert.equal(dryMultiSecondAfterDry?.carriedBalanceKobo, 25_000);
    const dryMultiSourceAfterDry = await invoiceModel
      .findById(dryMultiSource._id)
      .lean();
    assert.equal(dryMultiSourceAfterDry?.status, "sent");
    assert.equal(dryMultiSourceAfterDry?.balanceKobo, 10_000);
    const dryCustomerAfter = await customerModel
      .findById(dryCustomer._id)
      .lean();
    assert.equal(dryCustomerAfter?.creditBalanceKobo, 0);

    // The real run matches the dry-run preview for the multi-bill chain.
    const realDryRun = await runCarriedBalanceMigration();
    assert.equal(realDryRun.reconciled, 4);
    const realMultiFirstResult = realDryRun.results.find(
      (result) => result.number === dryMultiFirst.number,
    );
    const realMultiSecondResult = realDryRun.results.find(
      (result) => result.number === dryMultiSecond.number,
    );
    assert.deepEqual(realMultiFirstResult, dryMultiFirstResult);
    assert.deepEqual(realMultiSecondResult, dryMultiSecondResult);
    const dryMultiSecondAfter = await invoiceModel
      .findById(dryMultiSecond._id)
      .lean();
    assert.equal(dryMultiSecondAfter?.totalKobo, 20_000);
    assert.equal(dryMultiSecondAfter?.carriedBalanceKobo, 15_000);
    assert.equal(
      dryMultiSecondAfter?.carriedFrom?.[0]?.invoiceId.toString(),
      dryMultiFirst._id.toString(),
    );
  } finally {
    await db.close();
  }
});

/**
 * Legacy payments must stay consistent when migration moves overpaid money to
 * customer credit: empty-allocation payments still reverse correctly, prior
 * partial refunds only shrink the unreversed allocation, and a chargeback
 * takes any excess off customer credit instead of leaving it behind.
 */
test("carried-balance migration keeps legacy payments and chargebacks consistent", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { runCarriedBalanceMigration },
      { recordPaymentRefundService },
      { recordRefundSchema },
      { processChargebackEvent },
      { default: invoiceModel },
      { default: customerModel },
      { default: paymentModel },
      { default: storeModel },
      { default: memberModel },
      fixtures,
    ] = await Promise.all([
      import("../scripts/migrate-carried-balances.js"),
      import("../services/refund.service.js"),
      import("../libs/validations.js"),
      import("../services/chargeback.service.js"),
      import("../models/invoice.model.js"),
      import("../models/customer.model.js"),
      import("../models/payment.model.js"),
      import("../models/store.model.js"),
      import("../models/member.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({
      owner: owner._id,
      name: "Legacy Payment Traders",
    });
    const tenantId = tenant._id.toString();
    const userId = owner._id.toString();
    await memberModel.collection.insertOne({
      organizationId: tenant._id,
      userId: owner._id,
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });
    const store = await storeModel.create({
      tenantId: tenant._id,
      owner: owner._id,
      businessName: "Legacy Payment Traders",
      category: ["provision"],
      address: "1 Test Road",
      store: { shop: "shop", location: "Main", landmark: "Near" },
      isDefault: true,
    });

    const baseTime = new Date("2026-02-01T09:00:00.000Z").getTime();
    let minute = 0;
    let numberSeq = 0;
    const nextTime = () => new Date(baseTime + minute++ * 60_000);

    const makeLegacy = async ({
      customerId,
      subtotalKobo,
      carriedBalanceKobo = 0,
      totalKobo,
      amountPaidKobo = 0,
      status,
      createdAt,
    }: {
      customerId: Types.ObjectId;
      subtotalKobo: number;
      carriedBalanceKobo?: number;
      totalKobo: number;
      amountPaidKobo?: number;
      status: "sent" | "partial" | "paid";
      createdAt: Date;
    }) => {
      numberSeq += 1;
      return invoiceModel.create({
        tenantId: tenant._id,
        customerId,
        customerSnapshot: { name: "Legacy Buyer", phone: "+2348000000000" },
        storeId: store._id,
        number: `INV-LEGACY-PAY-${numberSeq}`,
        tokenHash: `legacy-pay-${randomUUID()}`,
        tokenVersion: 0,
        items: [
          {
            productId: new Types.ObjectId(),
            name: "Legacy item",
            quantity: 1,
            catalogueUnitPriceKobo: subtotalKobo,
            unitPriceKobo: subtotalKobo,
            lineTotalKobo: subtotalKobo,
          },
        ],
        subtotalKobo,
        carriedBalanceKobo,
        carriedOutKobo: 0,
        carriedFrom: [],
        discountKobo: 0,
        totalKobo,
        amountPaidKobo,
        balanceKobo: Math.max(0, totalKobo - amountPaidKobo),
        status,
        createdBy: owner._id,
        events: [],
        createdAt,
      });
    };

    // 1. A legacy payment with empty allocations falls back to its own bill.
    const emptyCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Empty Alloc Buyer",
    });
    await makeLegacy({
      customerId: emptyCustomer._id,
      subtotalKobo: 100_000,
      totalKobo: 100_000,
      amountPaidKobo: 100_000,
      status: "paid",
      createdAt: nextTime(),
    });
    const emptyLegacy = await makeLegacy({
      customerId: emptyCustomer._id,
      subtotalKobo: 20_000,
      carriedBalanceKobo: 100_000,
      totalKobo: 120_000,
      amountPaidKobo: 120_000,
      status: "paid",
      createdAt: nextTime(),
    });
    const emptyPayment = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: emptyLegacy._id,
      customerId: emptyCustomer._id,
      provider: "cash",
      reference: `LEGACY-EMPTY-${randomUUID()}`,
      amountKobo: 120_000,
      status: "succeeded",
      allocations: [],
      refundedKobo: 0,
      recordedBy: owner._id,
    });

    // 2. Prior partial refunds must not let the migration shrink an allocation
    //    below the amount already refunded on that payment.
    const refundCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Partial Refund Buyer",
    });
    await makeLegacy({
      customerId: refundCustomer._id,
      subtotalKobo: 100_000,
      totalKobo: 100_000,
      amountPaidKobo: 100_000,
      status: "paid",
      createdAt: nextTime(),
    });
    const refundLegacy = await makeLegacy({
      customerId: refundCustomer._id,
      subtotalKobo: 20_000,
      carriedBalanceKobo: 100_000,
      totalKobo: 120_000,
      amountPaidKobo: 90_000,
      status: "partial",
      createdAt: nextTime(),
    });
    const refundPaymentOne = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: refundLegacy._id,
      customerId: refundCustomer._id,
      provider: "cash",
      reference: `LEGACY-REFUND-1-${randomUUID()}`,
      amountKobo: 100_000,
      status: "succeeded",
      allocations: [
        { invoiceId: refundLegacy._id.toString(), amountKobo: 100_000 },
      ],
      refundedKobo: 50_000,
      refunds: [
        {
          amountKobo: 50_000,
          method: "cash",
          recordedBy: userId,
          createdAt: nextTime(),
        },
      ],
      recordedBy: owner._id,
    });
    const refundPaymentTwo = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: refundLegacy._id,
      customerId: refundCustomer._id,
      provider: "cash",
      reference: `LEGACY-REFUND-2-${randomUUID()}`,
      amountKobo: 70_000,
      status: "succeeded",
      allocations: [
        { invoiceId: refundLegacy._id.toString(), amountKobo: 70_000 },
      ],
      refundedKobo: 30_000,
      refunds: [
        {
          amountKobo: 30_000,
          method: "cash",
          recordedBy: userId,
          createdAt: nextTime(),
        },
      ],
      recordedBy: owner._id,
    });

    // 3. A chargeback after migration also takes the moved overpayment off
    //    customer credit.
    const disputeCustomer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Dispute Buyer",
    });
    await makeLegacy({
      customerId: disputeCustomer._id,
      subtotalKobo: 100_000,
      totalKobo: 100_000,
      amountPaidKobo: 100_000,
      status: "paid",
      createdAt: nextTime(),
    });
    const disputeLegacy = await makeLegacy({
      customerId: disputeCustomer._id,
      subtotalKobo: 20_000,
      carriedBalanceKobo: 100_000,
      totalKobo: 120_000,
      amountPaidKobo: 90_000,
      status: "partial",
      createdAt: nextTime(),
    });
    const disputePayment = await paymentModel.create({
      tenantId: tenant._id,
      invoiceId: disputeLegacy._id,
      customerId: disputeCustomer._id,
      provider: "paystack",
      reference: `LEGACY-DISPUTE-${randomUUID()}`,
      amountKobo: 120_000,
      status: "succeeded",
      paidAt: nextTime(),
      allocations: [
        { invoiceId: disputeLegacy._id.toString(), amountKobo: 120_000 },
      ],
      refundedKobo: 30_000,
      refunds: [
        {
          amountKobo: 30_000,
          method: "cash",
          recordedBy: userId,
          createdAt: nextTime(),
        },
      ],
      recordedBy: owner._id,
    });

    const summary = await runCarriedBalanceMigration();
    assert.equal(summary.reconciled, 3, JSON.stringify(summary));
    assert.equal(summary.creditedKobo, 240_000);

    // Empty-allocation payment: materialized, shrunk, then refunded in full.
    const emptyAfter = await invoiceModel.findById(emptyLegacy._id).lean();
    assert.equal(emptyAfter?.totalKobo, 20_000);
    assert.equal(emptyAfter?.amountPaidKobo, 20_000);
    assert.equal(emptyAfter?.status, "paid");
    const emptyPaymentAfter = await paymentModel
      .findById(emptyPayment._id)
      .lean();
    assert.deepEqual(emptyPaymentAfter?.allocations, [
      { invoiceId: emptyLegacy._id.toString(), amountKobo: 20_000 },
    ]);
    assert.equal(
      (await customerModel.findById(emptyCustomer._id).lean())
        ?.creditBalanceKobo,
      100_000,
    );
    const emptyRefund = await recordPaymentRefundService(
      tenantId,
      userId,
      emptyPayment._id.toString(),
      recordRefundSchema.parse({ amountKobo: 120_000, method: "cash" }),
    );
    assert.equal(emptyRefund.success, true, JSON.stringify(emptyRefund));
    const emptyAfterRefund = await invoiceModel
      .findById(emptyLegacy._id)
      .lean();
    assert.equal(emptyAfterRefund?.amountPaidKobo, 0);
    assert.equal(emptyAfterRefund?.balanceKobo, 20_000);
    assert.equal(emptyAfterRefund?.status, "sent");
    assert.equal(
      (await customerModel.findById(emptyCustomer._id).lean())
        ?.creditBalanceKobo,
      0,
    );

    // Prior partial refunds: only the unreversed allocation shrinks.
    const refundLegacyAfter = await invoiceModel
      .findById(refundLegacy._id)
      .lean();
    assert.equal(refundLegacyAfter?.totalKobo, 20_000);
    assert.equal(refundLegacyAfter?.amountPaidKobo, 20_000);
    const refundP1After = await paymentModel
      .findById(refundPaymentOne._id)
      .lean();
    const refundP2After = await paymentModel
      .findById(refundPaymentTwo._id)
      .lean();
    assert.equal(refundP1After?.allocations?.[0]?.amountKobo, 70_000);
    assert.equal(refundP2After?.allocations?.[0]?.amountKobo, 30_000);
    assert.equal(
      (await customerModel.findById(refundCustomer._id).lean())
        ?.creditBalanceKobo,
      70_000,
    );

    const refundTwo = await recordPaymentRefundService(
      tenantId,
      userId,
      refundPaymentTwo._id.toString(),
      recordRefundSchema.parse({ amountKobo: 40_000, method: "cash" }),
    );
    assert.equal(refundTwo.success, true, JSON.stringify(refundTwo));
    assert.equal(
      (await invoiceModel.findById(refundLegacy._id).lean())?.amountPaidKobo,
      20_000,
    );
    assert.equal(
      (await customerModel.findById(refundCustomer._id).lean())
        ?.creditBalanceKobo,
      30_000,
    );

    const refundOne = await recordPaymentRefundService(
      tenantId,
      userId,
      refundPaymentOne._id.toString(),
      recordRefundSchema.parse({ amountKobo: 50_000, method: "cash" }),
    );
    assert.equal(refundOne.success, true, JSON.stringify(refundOne));
    const refundLegacyFinal = await invoiceModel
      .findById(refundLegacy._id)
      .lean();
    assert.equal(refundLegacyFinal?.amountPaidKobo, 0);
    assert.equal(refundLegacyFinal?.balanceKobo, 20_000);
    assert.equal(refundLegacyFinal?.status, "sent");
    assert.equal(
      (await customerModel.findById(refundCustomer._id).lean())
        ?.creditBalanceKobo,
      0,
    );

    // Chargeback variant: the moved overpayment comes off credit.
    const disputeAfter = await invoiceModel
      .findById(disputeLegacy._id)
      .lean();
    assert.equal(disputeAfter?.totalKobo, 20_000);
    assert.equal(disputeAfter?.amountPaidKobo, 20_000);
    const disputePaymentAfter = await paymentModel
      .findById(disputePayment._id)
      .lean();
    assert.equal(disputePaymentAfter?.allocations?.[0]?.amountKobo, 50_000);
    assert.equal(
      (await customerModel.findById(disputeCustomer._id).lean())
        ?.creditBalanceKobo,
      70_000,
    );

    await processChargebackEvent({
      type: "dispute.updated",
      stage: "resolved",
      disputeId: `DSP-LEGACY-${randomUUID()}`,
      reference: disputePayment.reference,
      status: "resolved",
      resolution: "merchant-accepted",
      transactionStatus: "reversed",
      amountKobo: 90_000,
      refundAmountKobo: 90_000,
      reason: "Not received",
      openedAt: new Date(),
      dueAt: new Date(Date.now() + 86_400_000),
    });
    const disputeFinal = await invoiceModel
      .findById(disputeLegacy._id)
      .lean();
    assert.equal(disputeFinal?.amountPaidKobo, 0);
    assert.equal(disputeFinal?.balanceKobo, 20_000);
    assert.equal(disputeFinal?.status, "sent");
    assert.equal(
      (await customerModel.findById(disputeCustomer._id).lean())
        ?.creditBalanceKobo,
      0,
    );
    const disputePaymentFinal = await paymentModel
      .findById(disputePayment._id)
      .lean();
    assert.equal(disputePaymentFinal?.status, "reversed");
  } finally {
    await db.close();
  }
});
