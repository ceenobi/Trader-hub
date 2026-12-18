import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * The invoice detail payload carries a shelf-ordered pick list resolved from
 * the product rows at the invoice's location, and the transfer detail carries
 * the source shelf code. Both are derived on read, so a moved product is
 * reflected the next time the page loads.
 */
test("invoice pick list and transfer shelf code resolve from product stock rows", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createProductService },
      {
        createInvoiceService,
        getInvoiceService,
      },
      {
        createTransferService,
        getTransferService,
      },
      { default: storeModel },
      { default: tenantModel },
      { default: memberModel },
      { default: authUserModel },
      fixtures,
    ] = await Promise.all([
      import("../services/product.service.js"),
      import("../services/invoice.service.js"),
      import("../services/stock-transfer.service.js"),
      import("../models/store.model.js"),
      import("../models/tenant.model.js"),
      import("../models/member.model.js"),
      import("../models/auth-user.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id, name: "Picker Traders" });
    await memberModel.collection.insertOne({
      organizationId: tenant._id,
      userId: owner._id,
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });
    const tenantId = tenant._id.toString();
    const userId = owner._id.toString();

    const [mainStore, annexStore] = await storeModel.create([
      {
        tenantId: tenant._id,
        owner: owner._id,
        businessName: "Picker Traders",
        category: ["provision"],
        address: "1 Test Road",
        store: { shop: "shop", location: "Main", landmark: "Near" },
        isDefault: true,
      },
      {
        tenantId: tenant._id,
        owner: owner._id,
        businessName: "Picker Traders",
        category: ["provision"],
        address: "2 Test Road",
        store: { shop: "shop", location: "Annex", landmark: "Near" },
      },
    ]);

    const productInput = (name: string, mainBin: string | undefined) => ({
      name,
      category: "foodstuff",
      sellingUnit: "bag",
      prices: { retailPriceKobo: 100_000 },
      priceBreaks: [],
      stockByLocation: [
        {
          storeId: mainStore._id.toString(),
          quantity: 20,
          ...(mainBin && { binLocation: mainBin }),
        },
        { storeId: annexStore._id.toString(), quantity: 5 },
      ],
    });
    const rice = await createProductService(
      tenantId,
      productInput("Rice", "B4"),
      true,
      userId,
    );
    const beans = await createProductService(
      tenantId,
      productInput("Beans", "A10"),
      true,
      userId,
    );
    const soap = await createProductService(
      tenantId,
      productInput("Soap", undefined),
      true,
      userId,
    );
    assert.equal(rice.success, true, JSON.stringify(rice));
    assert.equal(beans.success, true, JSON.stringify(beans));
    assert.equal(soap.success, true, JSON.stringify(soap));
    if (!rice.success || !beans.success || !soap.success) return;

    const customer = await fixtures.makeCustomer({
      tenantId: tenant._id,
      createdBy: owner._id,
    });
    const issued = await createInvoiceService(tenantId, userId, "owner", {
      customerId: customer._id.toString(),
      storeId: mainStore._id.toString(),
      items: [
        { productId: rice.product._id.toString(), quantity: 2 },
        { productId: beans.product._id.toString(), quantity: 1 },
        { productId: soap.product._id.toString(), quantity: 4 },
      ],
      carryPreviousBalance: false,
      overrideCreditLimit: false,
    });
    assert.equal(issued.success, true, JSON.stringify(issued));
    if (!issued.success) return;

    const detail = await getInvoiceService(
      tenantId,
      issued.invoice._id,
      true,
    );
    assert.equal(detail.success, true, JSON.stringify(detail));
    if (!detail.success) return;
    assert.equal(detail.pickList.location, "Main");
    assert.equal(detail.pickList.storeId, mainStore._id.toString());
    assert.deepEqual(
      detail.pickList.items.map((item) => [item.name, item.quantity, item.binLocation]),
      [
        ["Beans", 1, "A10"],
        ["Rice", 2, "B4"],
        ["Soap", 4, null],
      ],
    );

    const transfer = await createTransferService(tenantId, userId, {
      productId: rice.product._id.toString(),
      fromStoreId: mainStore._id.toString(),
      toStoreId: annexStore._id.toString(),
      quantity: 1,
      condition: "new",
    });
    assert.equal(transfer.success, true, JSON.stringify(transfer));
    if (!transfer.success) return;

    const transferDetail = await getTransferService(
      tenantId,
      transfer.transfer._id.toString(),
    );
    assert.equal(transferDetail.success, true, JSON.stringify(transferDetail));
    if (transferDetail.success) {
      assert.equal(transferDetail.transfer.fromBinLocation, "B4");
    }
  } finally {
    await db.close();
  }
});
