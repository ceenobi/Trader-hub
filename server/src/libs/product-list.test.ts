import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import {
  listProductsQuerySchema,
  productIdParamSchema,
  updateProductSchema,
} from "./validations.js";
import {
  buildProductFilter,
  getLocationStockStatus,
  getPaginationMeta,
  getProductService,
  rollupStockStatus,
  updateProductService,
} from "../services/product.service.js";

test("per-location stock status uses the store threshold", () => {
  assert.equal(getLocationStockStatus(0, 10), "out");
  assert.equal(getLocationStockStatus(10, 10), "low");
  assert.equal(getLocationStockStatus(11, 10), "healthy");
});

test("product stock rolls up low when any location needs attention", () => {
  assert.equal(rollupStockStatus([]), "out");
  assert.equal(rollupStockStatus(["out", "out"]), "out");
  assert.equal(rollupStockStatus(["out", "healthy"]), "low");
  assert.equal(rollupStockStatus(["low", "healthy"]), "low");
  assert.equal(rollupStockStatus(["healthy", "healthy"]), "healthy");
});

test("pagination metadata is consistent at boundaries", () => {
  assert.deepEqual(getPaginationMeta(1, 20, 0), {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNext: false,
    hasPrev: false,
  });
  assert.deepEqual(getPaginationMeta(2, 20, 45), {
    page: 2,
    limit: 20,
    total: 45,
    totalPages: 3,
    hasNext: true,
    hasPrev: true,
  });
});

test("product query defaults, coercion, and caps are applied", () => {
  const defaults = listProductsQuerySchema.parse({});
  assert.equal(defaults.page, 1);
  assert.equal(defaults.limit, 20);
  assert.equal(defaults.stockStatus, "all");
  assert.equal(defaults.sort, "createdAt");
  assert.equal(defaults.order, "desc");

  const parsed = listProductsQuerySchema.parse({
    page: "3",
    limit: "10",
    search: "  rice  ",
    sellingUnit: "bag",
    minPriceKobo: "1000",
    maxPriceKobo: "5000",
    stockStatus: "low",
  });
  assert.equal(parsed.page, 3);
  assert.equal(parsed.limit, 10);
  assert.equal(parsed.search, "rice");
  assert.equal(parsed.minPriceKobo, 1000);

  assert.equal(
    listProductsQuerySchema.safeParse({ limit: "101" }).success,
    false,
  );
  assert.equal(
    listProductsQuerySchema.safeParse({ page: "0" }).success,
    false,
  );
  assert.equal(
    listProductsQuerySchema.safeParse({
      minPriceKobo: "5000",
      maxPriceKobo: "1000",
    }).success,
    false,
  );
  assert.equal(
    listProductsQuerySchema.safeParse({ unknown: "value" }).success,
    false,
  );
});

test("product detail rejects malformed ids before touching the database", async () => {
  assert.equal(
    productIdParamSchema.safeParse({ productId: "not-an-id" }).success,
    false,
  );
  const result = await getProductService("507f1f77bcf86cd799439011", "bad");
  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.status, 400);
    assert.equal(result.message, "Invalid product.");
  }
});

test("product update accepts partial fields but not empty or unknown fields", () => {
  assert.equal(updateProductSchema.safeParse({}).success, false);
  assert.equal(
    updateProductSchema.safeParse({ name: "New name" }).success,
    true,
  );
  assert.equal(
    updateProductSchema.safeParse({
      prices: { retailPriceKobo: 1000 },
      priceBreaks: [],
    }).success,
    true,
  );
  assert.equal(
    updateProductSchema.safeParse({ tenantId: "507f1f77bcf86cd799439011" })
      .success,
    false,
  );
});

test("product update rejects malformed ids before touching the database", async () => {
  const result = await updateProductService(
    "507f1f77bcf86cd799439011",
    "bad",
    { name: "New name" },
  );
  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.status, 400);
    assert.equal(result.message, "Invalid product.");
  }
});

test("product filter stays tenant scoped and escapes search input", () => {
  const tenantId = new Types.ObjectId();
  const query = listProductsQuerySchema.parse({
    search: "rice.*",
    category: "food",
    storeId: "507f1f77bcf86cd799439011",
  });
  const filter = buildProductFilter(query, tenantId);
  const conditions = (filter as Record<string, unknown>).$and as Array<
    Record<string, unknown>
  >;

  assert.equal(conditions.length, 5);
  assert.deepEqual(conditions[0], { tenantId });
  assert.deepEqual(conditions[1], { archivedAt: { $exists: false } });
  const searchClauses = conditions[2].$or as Array<{
    name: { $regex: string };
  }>;
  assert.equal(searchClauses[0].name.$regex, "rice\\.\\*");
  assert.equal(conditions[3].category, "food");
  assert.equal(
    (conditions[4]["stockByLocation.storeId"] as Types.ObjectId).toString(),
    "507f1f77bcf86cd799439011",
  );
});
