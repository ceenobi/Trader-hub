import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * Catalogue events. The interesting one is the price change: the product-level
 * prices mirror the first variant, so a naive diff would report "no change"
 * when a later variant's price moved. Both cases are covered.
 */
test("price and cost edits are recorded as such, and customer changes leave one row each", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createProductService, updateProductService },
      {
        createCustomerService,
        updateCustomerService,
        deleteCustomerService,
      },
      { default: AuditLog },
      { default: authUserModel },
      { default: memberModel },
      { default: tenantModel },
      { default: storeModel },
    ] = await Promise.all([
      import("../services/product.service.js"),
      import("../services/customer.service.js"),
      import("../models/audit-log.model.js"),
      import("../models/auth-user.model.js"),
      import("../models/member.model.js"),
      import("../models/tenant.model.js"),
      import("../models/store.model.js"),
    ]);

    const tenantId = new Types.ObjectId();
    const ownerId = new Types.ObjectId();

    await tenantModel.collection.insertOne({
      _id: tenantId,
      name: "Catalogue Traders",
      owner: ownerId,
      isActive: true,
    });
    await memberModel.collection.insertOne({
      organizationId: tenantId,
      userId: ownerId,
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });
    await authUserModel.collection.insertOne({
      _id: ownerId,
      name: "Owner",
      email: "owner@example.com",
    });
    const store = await storeModel.create({
      tenantId,
      owner: ownerId,
      businessName: "Catalogue Traders",
      category: ["provision"],
      address: "1 Test Road",
      store: { shop: "shop", location: "Main", landmark: "Near" },
      isDefault: true,
    });

    const created = await createProductService(
      tenantId.toString(),
      {
        name: "Rice",
        category: "foodstuff",
        sellingUnit: "bag",
        prices: { retailPriceKobo: 2_500_000 },
        priceBreaks: [],
        stockByLocation: [{ storeId: store._id.toString(), quantity: 10 }],
      },
      true,
      ownerId.toString(),
    );
    assert.equal(created.success, true, JSON.stringify(created));

    const productId = (created as { product: { _id: Types.ObjectId } }).product._id.toString();

    // Price up: the specific action, not the generic "edited".
    await updateProductService(
      tenantId.toString(),
      productId,
      { prices: { retailPriceKobo: 3_000_000 } },
      true,
      ownerId.toString(),
    );

    // Cost only: the summary must not claim a price change.
    await updateProductService(
      tenantId.toString(),
      productId,
      { costPriceKobo: 1_800_000 },
      true,
      ownerId.toString(),
    );

    // Name only: the generic action.
    await updateProductService(
      tenantId.toString(),
      productId,
      { name: "Long grain rice" },
      true,
      ownerId.toString(),
    );

    const productRows = await AuditLog.find({
      targetType: "product",
    })
      .sort({ createdAt: 1 })
      .lean();
    assert.deepEqual(
      productRows.map((row) => row.action),
      [
        "product_created",
        "product_price_changed",
        "product_cost_changed",
        "product_updated",
      ],
    );
    assert.equal(productRows[1].metadata?.priceChanged, true);
    assert.equal(productRows[1].metadata?.costChanged, false);
    assert.equal(productRows[2].metadata?.priceChanged, false);
    assert.equal(productRows[2].metadata?.costChanged, true);
    // Every row names the actor, so "who did this" is never a guess.
    assert.ok(productRows.every((row) => row.actorId?.toString() === ownerId.toString()));

    // Customer lifecycle: three actions, three rows, one business.
    const customer = await createCustomerService(
      tenantId.toString(),
      ownerId.toString(),
      { name: "Ada", phone: "08012345678", priceProfile: "retail" },
    );
    assert.equal(customer.success, true);
    const customerId = (customer as { customer: { _id: string } }).customer._id;

    await updateCustomerService(
      tenantId.toString(),
      customerId,
      { name: "Ada Obi" },
      ownerId.toString(),
    );
    await deleteCustomerService(
      tenantId.toString(),
      customerId,
      ownerId.toString(),
    );

    const customerRows = await AuditLog.find({
      targetType: "customer",
    })
      .sort({ createdAt: 1 })
      .lean();
    assert.deepEqual(
      customerRows.map((row) => row.action),
      ["customer_created", "customer_updated", "customer_deleted"],
    );
    assert.ok(
      customerRows.every(
        (row) => row.tenantId?.toString() === tenantId.toString(),
      ),
    );
  } finally {
    await db.close();
  }
});
