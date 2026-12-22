import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";
import { orderFixtures } from "../libs/ai/order-fixtures.js";

/**
 * Phase 0 measurement for AI order capture: with a realistic catalogue and
 * 20 real-style order messages, how often does the Mongo-only resolver find
 * the right product, and how often is it confident enough to auto-match?
 *
 * The point is the printed rate, not a perfect score: it decides the
 * thresholds and shows where the vector index (Phase 1) is needed.
 */
test("order capture resolves fixture lines against a seeded catalogue", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  const [
    { default: productModel },
    { default: customerModel },
    { resolveCustomer, resolveProductLine },
  ] = await Promise.all([
    import("../models/product.model.js"),
    import("../models/customer.model.js"),
    import("../services/ai-order.service.js"),
  ]);

  const tenantId = new Types.ObjectId();
  const products = [
    { name: "Indomie Instant Noodles", category: "foodstuff", sellingUnit: "carton" },
    { name: "Royal Stallion Rice 50kg", category: "grains", sellingUnit: "bag" },
    { name: "Peak Milk Powder", category: "dairy", sellingUnit: "carton" },
    { name: "Ankara Fabric", category: "textiles", sellingUnit: "yard" },
    { name: "Dangote Sugar 50kg", category: "foodstuff", sellingUnit: "bag" },
    { name: "Golden Penny Semovita", category: "foodstuff", sellingUnit: "carton" },
    { name: "Milo Chocolate Drink", category: "beverages", sellingUnit: "pack" },
    { name: "Blue Band Margarine", category: "provisions", sellingUnit: "pack" },
  ];
  await productModel.collection.insertMany(
    products.map((product) => ({ ...product, tenantId })),
  );
  await customerModel.collection.insertMany([
    { tenantId, name: "Mama Ngozi", phone: "+2348011122233", isActive: true },
    { tenantId, name: "Chinedu Okafor", phone: "08034567890", isActive: true },
    { tenantId, name: "Aisha Bello", phone: "+2347065432109", isActive: true },
    { tenantId, name: "Emeka Nwosu", phone: "09012223344", isActive: true },
  ]);

  let expectedLines = 0;
  let autoCorrect = 0;
  let recalled = 0;
  let falsePositives = 0;
  const misses: string[] = [];

  for (const fixture of orderFixtures) {
    for (const item of fixture.items) {
      const result = await resolveProductLine(tenantId.toString(), {
        rawName: item.rawName,
        unit: item.unit,
      });
      if (!item.expectProduct) {
        if (result.match) {
          falsePositives += 1;
          misses.push(
            `${fixture.name}: "${item.rawName}" wrongly matched ${result.match.name}`,
          );
        }
        continue;
      }

      expectedLines += 1;
      const names = [
        ...(result.match ? [result.match.name] : []),
        ...result.candidates.map((candidate) => candidate.name),
      ];
      if (result.match?.name === item.expectProduct) autoCorrect += 1;
      if (item.expectAuto) {
        assert.equal(
          result.match?.name,
          item.expectProduct,
          `${fixture.name}: "${item.rawName}" should auto-match`,
        );
      }
      if (names.includes(item.expectProduct)) {
        recalled += 1;
      } else {
        misses.push(
          `${fixture.name}: "${item.rawName}" did not find ${item.expectProduct} (saw ${names.join(", ") || "nothing"})`,
        );
      }
    }

    if (fixture.expectCustomer && fixture.customer) {
      const customer = await resolveCustomer(
        tenantId.toString(),
        fixture.customer,
      );
      assert.equal(
        customer.match?.name,
        fixture.expectCustomer,
        `${fixture.name}: customer should auto-match`,
      );
    }
  }

  const autoRate = autoCorrect / expectedLines;
  const recallRate = recalled / expectedLines;
  console.log(
    `Phase 0 matching: auto ${autoCorrect}/${expectedLines} (${Math.round(autoRate * 100)}%), ` +
      `found in match or candidates ${recalled}/${expectedLines} (${Math.round(recallRate * 100)}%), ` +
      `false positives ${falsePositives}`,
  );
  for (const miss of misses) console.log(`  - ${miss}`);

  assert.equal(falsePositives, 0, "a confident wrong match is the one failure that matters");
  assert.ok(recallRate >= 0.9, `recall was ${recallRate}`);
  assert.ok(autoRate >= 0.5, `auto-match rate was ${autoRate}`);
});
