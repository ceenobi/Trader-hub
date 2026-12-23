import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * The data check is advisory: it groups rows that look like the same person or
 * product, per business, and never merges anything.
 */
test("the data check groups likely duplicates per tenant", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  const [
    { default: customerModel },
    { default: productModel },
    { getDataQualityReportService },
  ] = await Promise.all([
    import("../models/customer.model.js"),
    import("../models/product.model.js"),
    import("../services/data-quality.service.js"),
  ]);

  const tenantId = new Types.ObjectId();
  const otherTenantId = new Types.ObjectId();

  await customerModel.collection.insertMany([
    { tenantId, name: "Mama Ngozi", phone: "+2348011122233", isActive: true },
    { tenantId, name: "Mama Ngozi Stores", phone: "08099998888", isActive: true },
    { tenantId, name: "Aisha Bello", phone: "08011122233", isActive: true },
    { tenantId, name: "Chinedu", phone: "08034560000", isActive: true },
    { tenantId, name: "Chinedu Okafor", phone: "08034560001", isActive: true },
    { tenantId, name: "Emeka", phone: "08077770000", isActive: true },
    // Inactive rows are not part of the check.
    { tenantId, name: "Old twin", phone: "+2348011122233", isActive: false },
    // Another business with the same phone must not be grouped with ours.
    { tenantId: otherTenantId, name: "Mama Ngozi", phone: "+2348011122233", isActive: true },
  ]);

  await productModel.collection.insertMany([
    { tenantId, name: "Indomie Instant Noodles", category: "food", sellingUnit: "carton" },
    { tenantId, name: "indomie instant noodles", category: "food", sellingUnit: "carton" },
    { tenantId, name: "Peak Milk Powder", category: "dairy", sellingUnit: "carton" },
    { tenantId, name: "Archived twin", category: "food", sellingUnit: "carton", archivedAt: new Date() },
    { tenantId: otherTenantId, name: "Indomie Instant Noodles", category: "food", sellingUnit: "carton" },
  ]);

  const report = await getDataQualityReportService(tenantId.toString());

  // Same phone tail: the first two "Mama Ngozi" rows (active only).
  const phoneGroup = report.customers.find((group) => group.reason === "phone");
  assert.ok(phoneGroup);
  assert.deepEqual(
    phoneGroup.records.map((record) => record.name).sort(),
    ["Aisha Bello", "Mama Ngozi"],
  );
  assert.ok(
    !phoneGroup.records.some((record) => record.name === "Old twin"),
    "inactive rows are ignored",
  );
  // deepEqual above already proves the other tenant's identical row is out.

  // A close name with no shared phone.
  const similar = report.customers.find(
    (group) =>
      group.reason === "similar-name" &&
      group.records.some((record) => record.name === "Chinedu Okafor"),
  );
  assert.ok(similar, "Chinedu and Chinedu Okafor should be suggested");
  assert.ok(similar.records.some((record) => record.name === "Chinedu"));

  // Products: one case-only duplicate, not the archived or other-tenant ones.
  assert.equal(report.products.length, 1);
  assert.equal(report.products[0].records.length, 2);
  assert.deepEqual(
    report.products[0].records.map((record) => record.name.toLowerCase()).sort(),
    ["indomie instant noodles", "indomie instant noodles"],
  );
});
