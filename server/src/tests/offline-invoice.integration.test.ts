import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * Offline invoice capture sends a client-generated idempotency key. Replaying
 * the same invoice after a lost response must return the original invoice and
 * never deduct stock, bill the customer, or write audit rows twice.
 */
test("offline invoice creation is idempotent and deducts stock once", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createProductService },
      { createInvoiceService },
      { createInvoiceSchema },
      { default: invoiceModel },
      { default: productModel },
      { default: storeModel },
      { default: tenantModel },
      { default: memberModel },
      { default: auditLogModel },
      fixtures,
    ] = await Promise.all([
      import("../services/product.service.js"),
      import("../services/invoice.service.js"),
      import("../libs/validations.js"),
      import("../models/invoice.model.js"),
      import("../models/product.model.js"),
      import("../models/store.model.js"),
      import("../models/tenant.model.js"),
      import("../models/member.model.js"),
      import("../models/audit-log.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({
      owner: owner._id,
      name: "Offline Traders",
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
      businessName: "Offline Traders",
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
        stockByLocation: [
          { storeId: store._id.toString(), quantity: 10 },
        ],
      },
      true,
      userId,
    );
    assert.equal(created.success, true, JSON.stringify(created));
    if (!created.success) return;
    const productId = created.product._id;

    const customer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
      name: "Ada Buyer",
    });

    const payload = createInvoiceSchema.parse({
      customerId: customer._id.toString(),
      storeId: store._id.toString(),
      items: [{ productId: productId.toString(), quantity: 2 }],
      carryPreviousBalance: false,
      overrideCreditLimit: false,
      idempotencyKey: "offline-invoice-12345678",
    });

    const first = await createInvoiceService(
      tenantId,
      userId,
      "owner",
      payload,
    );
    assert.equal(first.success, true, JSON.stringify(first));
    if (!first.success) return;
    assert.equal(first.replayed, undefined);
    assert.equal(first.invoice.totalKobo, 100_000);

    const stockQuantity = async () => {
      const product = await productModel.findById(productId).lean();
      assert.ok(product);
      const rows = product.variants.length
        ? product.variants.flatMap((variant) => variant.stockByLocation)
        : product.stockByLocation;
      return rows
        .filter((row) => row.storeId.toString() === store._id.toString())
        .reduce((total, row) => total + row.quantity, 0);
    };
    assert.equal(await stockQuantity(), 8);

    const replay = await createInvoiceService(
      tenantId,
      userId,
      "owner",
      payload,
    );
    assert.equal(replay.success, true, JSON.stringify(replay));
    if (!replay.success) return;
    assert.equal(replay.replayed, true);
    assert.equal(replay.invoice._id, first.invoice._id);
    assert.equal(replay.token, first.token);
    assert.equal(replay.payUrl, first.payUrl);
    assert.equal(await stockQuantity(), 8);
    assert.equal(await invoiceModel.countDocuments({ tenantId: tenant._id }), 1);
    assert.equal(
      await auditLogModel.countDocuments({
        tenantId: tenant._id,
        action: "invoice_issued",
      }),
      1,
    );

    // A new client key is a new sale and deducts again.
    const second = await createInvoiceService(
      tenantId,
      userId,
      "owner",
      { ...payload, idempotencyKey: "offline-invoice-87654321" },
    );
    assert.equal(second.success, true, JSON.stringify(second));
    if (!second.success) return;
    assert.notEqual(second.invoice._id, first.invoice._id);
    assert.equal(await stockQuantity(), 6);
    assert.equal(await invoiceModel.countDocuments({ tenantId: tenant._id }), 2);

    // Leave the tenant reference exercised so the fixture stays meaningful.
    assert.ok(await tenantModel.findById(tenant._id).lean());
    assert.ok(Types.ObjectId.isValid(store._id.toString()));
  } finally {
    await db.close();
  }
});
