import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * A shelf/bin code belongs to a product's stock row at a location. It is set
 * with opening stock, returned by the product endpoints (so the product and
 * location views can show it), and survives partial updates that do not
 * mention stock.
 */
test("shelf/bin codes round-trip through create, read, and update", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createProductService, getProductService, updateProductService },
      { default: storeModel },
    ] = await Promise.all([
      import("../services/product.service.js"),
      import("../models/store.model.js"),
    ]);

    const tenantId = new Types.ObjectId();
    const ownerId = new Types.ObjectId();
    const store = await storeModel.create({
      tenantId,
      owner: ownerId,
      businessName: "Locator Traders",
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
        stockByLocation: [
          { storeId: store._id.toString(), quantity: 10, binLocation: "A3" },
        ],
      },
      true,
      ownerId.toString(),
    );
    assert.equal(created.success, true, JSON.stringify(created));
    const productId = created.product._id.toString();

    const fetched = await getProductService(tenantId.toString(), productId);
    assert.equal(fetched.success, true);
    if (fetched.success) {
      assert.equal(fetched.product.stockByLocation[0]?.binLocation, "A3");
      assert.equal(
        fetched.product.variants[0]?.stockByLocation[0]?.binLocation,
        "A3",
      );
    }

    // Partial edit (name only) keeps the shelf code.
    const renamed = await updateProductService(
      tenantId.toString(),
      productId,
      { name: "Long grain rice" },
      true,
      ownerId.toString(),
    );
    assert.equal(renamed.success, true, JSON.stringify(renamed));
    const afterRename = await getProductService(tenantId.toString(), productId);
    if (afterRename.success) {
      assert.equal(afterRename.product.stockByLocation[0]?.binLocation, "A3");
    }

    // Moving the shelf updates the code.
    const moved = await updateProductService(
      tenantId.toString(),
      productId,
      {
        stockByLocation: [
          { storeId: store._id.toString(), quantity: 10, binLocation: "B4" },
        ],
      },
      true,
      ownerId.toString(),
    );
    assert.equal(moved.success, true, JSON.stringify(moved));
    const afterMove = await getProductService(tenantId.toString(), productId);
    if (afterMove.success) {
      assert.equal(afterMove.product.stockByLocation[0]?.binLocation, "B4");
    }
  } finally {
    await db.close();
  }
});
