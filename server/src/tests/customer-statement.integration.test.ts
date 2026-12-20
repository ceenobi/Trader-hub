import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * A customer's shareable statement is a no-login page listing their issued
 * bills and balances. Drafts and voided bills never appear, totals match the
 * bills shown, open bills link to working public pay pages, and bumping the
 * customer's statement token version or deactivating them closes the link.
 */
test("customer statement: public link, totals, exclusions and revocation", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const { createTestActor, request, withServer } = await import(
      "./http-harness.js"
    );
    const [
      { default: authUserModel },
      { default: customerModel },
      { default: invoiceModel },
      { default: storeModel },
      fixtures,
      { createInvoiceToken, invoiceTokenHash },
      { createStatementToken },
    ] = await Promise.all([
      import("../models/auth-user.model.js"),
      import("../models/customer.model.js"),
      import("../models/invoice.model.js"),
      import("../models/store.model.js"),
      import("./fixtures.js"),
      import("../libs/invoice-token.js"),
      import("../libs/customer-statement-token.js"),
    ]);

    await withServer(async (baseUrl) => {
      const actor = await createTestActor({
        isOnboarded: true,
        name: "Ada Trader",
      });
      const tenantId = new Types.ObjectId(actor.tenantId);
      const ownerId = new Types.ObjectId(actor.userId);

      await authUserModel.updateOne(
        { _id: ownerId },
        { $set: { phone: "08030000000" } },
      );
      const store = await storeModel.create({
        tenantId,
        owner: ownerId,
        businessName: "Ade Textiles & Co",
        category: ["provision"],
        address: "12 Balogun Street, Lagos",
        store: { shop: "shop", location: "Balogun", landmark: "Near gate" },
        isDefault: true,
      });
      // Writes (including resetting the statement link) need an active plan.
      const trial = await actor.request("/v1/subscriptions/trial", {
        method: "POST",
        body: { planId: "monthly" },
      });
      assert.equal(trial.status, 201);
      const customer = await fixtures.makeCustomer({
        tenantId,
        createdBy: ownerId,
        name: "Chika Obi",
      });

      const makeBill = async (options: {
        number: string;
        totalKobo: number;
        amountPaidKobo?: number;
        status: "draft" | "sent" | "partial" | "paid" | "void";
        dueDate?: Date;
        createdAt: Date;
      }) => {
        const _id = new Types.ObjectId();
        const amountPaidKobo = options.amountPaidKobo ?? 0;
        const uncounted =
          options.status === "draft" || options.status === "void";
        const balanceKobo = uncounted
          ? options.totalKobo
          : Math.max(0, options.totalKobo - amountPaidKobo);
        await invoiceModel.create({
          _id,
          tenantId,
          customerId: customer._id,
          storeId: store._id,
          number: options.number,
          tokenHash: invoiceTokenHash(createInvoiceToken(_id.toString(), 0)),
          tokenVersion: 0,
          createdBy: ownerId,
          customerSnapshot: { name: customer.name, phone: customer.phone },
          items: [
            {
              productId: new Types.ObjectId(),
              name: "Ankara 6 yards",
              quantity: 1,
              catalogueUnitPriceKobo: options.totalKobo,
              unitPriceKobo: options.totalKobo,
              lineTotalKobo: options.totalKobo,
            },
          ],
          subtotalKobo: options.totalKobo,
          totalKobo: options.totalKobo,
          amountPaidKobo,
          balanceKobo,
          status: options.status,
          ...(options.dueDate && { dueDate: options.dueDate }),
          createdAt: options.createdAt,
          updatedAt: options.createdAt,
        });
        return _id;
      };

      const day = (offset: number) =>
        new Date(Date.now() + offset * 24 * 60 * 60 * 1000);

      await makeBill({
        number: "INV-0001",
        totalKobo: 500_000,
        amountPaidKobo: 500_000,
        status: "paid",
        createdAt: day(-20),
      });
      const partialId = await makeBill({
        number: "INV-0002",
        totalKobo: 900_000,
        amountPaidKobo: 400_000,
        status: "partial",
        dueDate: day(-1),
        createdAt: day(-15),
      });
      const sentId = await makeBill({
        number: "INV-0003",
        totalKobo: 200_000,
        status: "sent",
        createdAt: day(-5),
      });
      await makeBill({
        number: "INV-0004",
        totalKobo: 300_000,
        status: "draft",
        createdAt: day(-3),
      });
      await makeBill({
        number: "INV-0005",
        totalKobo: 700_000,
        status: "void",
        createdAt: day(-2),
      });

      // Another tenant's bill that happens to reference the same customer id
      // must never leak into this customer's statement.
      await invoiceModel.create({
        tenantId: new Types.ObjectId(),
        customerId: customer._id,
        storeId: store._id,
        number: "INV-OTHER",
        tokenHash: invoiceTokenHash(createInvoiceToken(new Types.ObjectId().toString(), 0)),
        createdBy: ownerId,
        customerSnapshot: { name: customer.name, phone: customer.phone },
        items: [
          {
            productId: new Types.ObjectId(),
            name: "Other tenant item",
            quantity: 1,
            catalogueUnitPriceKobo: 9_999_900,
            unitPriceKobo: 9_999_900,
            lineTotalKobo: 9_999_900,
          },
        ],
        subtotalKobo: 9_999_900,
        totalKobo: 9_999_900,
        amountPaidKobo: 0,
        balanceKobo: 9_999_900,
        status: "sent",
        createdAt: day(-1),
        updatedAt: day(-1),
      });

      // Customer detail carries the shareable statement URL.
      const detail = await actor.request(`/v1/customers/${customer._id}`);
      assert.equal(detail.status, 200);
      const statementUrl = detail.json.body.statementUrl as string;
      const customerId = customer._id.toString();
      assert.equal(
        statementUrl,
        `${new URL(statementUrl).origin}/statement/${customerId}/${createStatementToken(customerId, 0)}`,
      );
      const statementPath = new URL(statementUrl).pathname;

      // Public page: no cookie needed, same trader branding and totals.
      const page = await request(baseUrl, statementPath);
      assert.equal(page.status, 200);
      assert.equal(page.headers.get("cache-control"), "no-store");
      assert.match(page.headers.get("content-type") ?? "", /text\/html/);
      assert.match(page.text, /Ade Textiles &amp; Co/);
      assert.match(page.text, /Chika Obi/);
      assert.match(page.text, /₦16,000/);
      assert.match(page.text, /₦9,000/);
      assert.match(page.text, /₦7,000/);
      assert.match(page.text, /INV-0001/);
      assert.match(page.text, /INV-0002/);
      assert.match(page.text, /INV-0003/);
      assert.match(page.text, /Overdue/);
      assert.match(page.text, /Awaiting payment/);
      assert.doesNotMatch(page.text, /INV-0004/);
      assert.doesNotMatch(page.text, /INV-0005/);
      assert.doesNotMatch(page.text, /INV-OTHER/);
      assert.doesNotMatch(page.text, /99,999/);
      assert.match(page.text, /wa\.me\/2348030000000/);

      // Open bills link to their existing public pay page; paid ones do not.
      const openToken = createInvoiceToken(sentId.toString(), 0);
      assert.match(page.text, new RegExp(`/pay/${openToken}`));
      assert.match(
        page.text,
        new RegExp(`/pay/${createInvoiceToken(partialId.toString(), 0)}`),
      );
      const bill = await request(baseUrl, `/pay/${openToken}`);
      assert.equal(bill.status, 200);
      assert.match(bill.text, /INV-0003/);

      // A wrong token, an invalid id and an unknown customer all 404 alike.
      const wrongToken = await request(
        baseUrl,
        `/statement/${customerId}/${createStatementToken(customerId, 1)}`,
      );
      assert.equal(wrongToken.status, 404);
      assert.equal(wrongToken.headers.get("cache-control"), "no-store");
      assert.match(wrongToken.text, /not valid/);
      const badId = await request(baseUrl, `/statement/not-an-id/token`);
      assert.equal(badId.status, 404);
      assert.equal(badId.headers.get("cache-control"), "no-store");
      const unknownId = new Types.ObjectId().toString();
      const unknown = await request(
        baseUrl,
        `/statement/${unknownId}/${createStatementToken(unknownId, 0)}`,
      );
      assert.equal(unknown.status, 404);
      assert.equal(unknown.headers.get("cache-control"), "no-store");

      // Resetting the link revokes the old one and issues a new one.
      const rotated = await actor.request(
        `/v1/customers/${customer._id}/statement-link/rotate`,
        { method: "POST", body: {} },
      );
      assert.equal(rotated.status, 200);
      const freshUrl = rotated.json.body.statementUrl as string;
      assert.notEqual(freshUrl, statementUrl);
      const freshPath = new URL(freshUrl).pathname;
      assert.equal((await request(baseUrl, statementPath)).status, 404);
      const freshDetail = await actor.request(
        `/v1/customers/${customer._id}`,
      );
      assert.equal(freshDetail.json.body.statementUrl, freshUrl);
      assert.equal((await request(baseUrl, freshPath)).status, 200);

      // A removed customer's statement is no longer reachable.
      await customerModel.updateOne(
        { _id: customer._id },
        { $set: { isActive: false } },
      );
      assert.equal((await request(baseUrl, freshPath)).status, 404);
    });
  } finally {
    await db.close();
  }
});
