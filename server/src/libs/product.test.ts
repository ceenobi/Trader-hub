import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import productModel from "../models/product.model.js";
import {
  hasCompleteTenantStock,
  isProductImageOwnedByTenant,
  resolveProductPrices,
} from "../services/product.service.js";
import { createProductSchema, UploadSchema } from "./validations.js";

const tenantId = "507f1f77bcf86cd799439011";
const firstStoreId = "507f1f77bcf86cd799439012";
const secondStoreId = "507f1f77bcf86cd799439013";
const productInput = {
  name: "Rice",
  category: "Groceries",
  sellingUnit: "bag",
  prices: {
    retailPriceKobo: 2_500_000,
  },
  priceBreaks: [],
  stockByLocation: [
    { storeId: firstStoreId, quantity: 10 },
    { storeId: secondStoreId, quantity: 0 },
  ],
};

const imageRef = (position: number) => ({
  url: `https://res.cloudinary.com/demo/image/upload/ownashop/products/${tenantId}/draft_123/${position}.jpg`,
  publicId: `ownashop/products/${tenantId}/draft_123/${position}`,
  position,
});

const imageDataUrl = "data:image/jpeg;base64,AA==";

test("product creation does not require images", () => {
  assert.equal(createProductSchema.safeParse(productInput).success, true);
});

test("quantity price breaks are optional", () => {
  const parsed = createProductSchema.safeParse({
    ...productInput,
    priceBreaks: undefined,
  });
  assert.equal(parsed.success, true);
  if (parsed.success) assert.deepEqual(parsed.data.priceBreaks, []);
});

test("product creation accepts customer prices and quantity breaks", () => {
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      prices: {
        retailPriceKobo: 2_500_000,
        semiWholesalePriceKobo: 2_000_000,
        bulkImporterPriceKobo: 1_500_000,
      },
      priceBreaks: [{ minimumQuantity: 6, unitPriceKobo: 1_250_000 }],
    }).success,
    true,
  );
});

test("unset customer prices resolve to the retail price", () => {
  assert.deepEqual(
    resolveProductPrices({ retailPriceKobo: 2_500_000 }),
    {
      retailPriceKobo: 2_500_000,
      semiWholesalePriceKobo: 2_500_000,
      bulkImporterPriceKobo: 2_500_000,
    },
  );
});

test("opening stock must include each tenant location exactly once", () => {
  const locations = [firstStoreId, secondStoreId];
  assert.equal(
    hasCompleteTenantStock(locations, [
      { storeId: firstStoreId, quantity: 3 },
      { storeId: secondStoreId, quantity: 0 },
    ]),
    true,
  );
  assert.equal(
    hasCompleteTenantStock(locations, [
      { storeId: firstStoreId, quantity: 3 },
    ]),
    false,
  );
  assert.equal(
    hasCompleteTenantStock(locations, [
      { storeId: firstStoreId, quantity: 3 },
      { storeId: firstStoreId, quantity: 0 },
    ]),
    false,
  );
  assert.equal(
    hasCompleteTenantStock(locations, [
      { storeId: firstStoreId, quantity: 3 },
      { storeId: tenantId, quantity: 0 },
    ]),
    false,
  );
});

test("stock can be split by condition per location", () => {
  const locations = [firstStoreId];
  assert.equal(
    hasCompleteTenantStock(locations, [
      { storeId: firstStoreId, quantity: 3, condition: "new" },
      { storeId: firstStoreId, quantity: 2, condition: "damaged" },
    ]),
    true,
  );
  assert.equal(
    hasCompleteTenantStock(locations, [
      { storeId: firstStoreId, quantity: 3, condition: "new" },
      { storeId: firstStoreId, quantity: 2, condition: "new" },
    ]),
    false,
  );
});

test("product creation rejects fractional, negative, and oversized prices", () => {
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      prices: { retailPriceKobo: 25000.5 },
    }).success,
    false,
  );
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      prices: { retailPriceKobo: -1 },
    }).success,
    false,
  );
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      prices: { retailPriceKobo: 1_000_000_001 },
    }).success,
    false,
  );
});

test("product creation rejects duplicate or invalid quantity breaks", () => {
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      priceBreaks: [
        { minimumQuantity: 6, unitPriceKobo: 1_500_000 },
        { minimumQuantity: 6, unitPriceKobo: 1_200_000 },
      ],
    }).success,
    false,
  );
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      priceBreaks: [{ minimumQuantity: 1, unitPriceKobo: 1_500_000 }],
    }).success,
    false,
  );
});

test("stock validation rejects duplicate condition rows and unknown conditions", () => {
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      stockByLocation: [
        { storeId: firstStoreId, quantity: 3 },
        { storeId: firstStoreId, quantity: 2, condition: "damaged" },
      ],
    }).success,
    true,
  );
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      stockByLocation: [
        { storeId: firstStoreId, quantity: 3, condition: "new" },
        { storeId: firstStoreId, quantity: 2, condition: "new" },
      ],
    }).success,
    false,
  );
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      stockByLocation: [
        { storeId: firstStoreId, quantity: 3, condition: "used" },
      ],
    }).success,
    false,
  );
});

test("product creation requires category and opening stock", () => {
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      category: " ",
    }).success,
    false,
  );
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      stockByLocation: [],
    }).success,
    false,
  );
});

test("product creation accepts up to five image references", () => {
  const images = [0, 1, 2, 3, 4].map(imageRef);
  assert.equal(
    createProductSchema.safeParse({ ...productInput, images }).success,
    true,
  );
});

test("product creation rejects more than five images", () => {
  const images = [0, 1, 2, 3, 4, 0].map(imageRef);
  assert.equal(
    createProductSchema.safeParse({ ...productInput, images }).success,
    false,
  );
});

test("image ownership is scoped to the tenant", () => {
  const image = imageRef(0);
  assert.equal(isProductImageOwnedByTenant(image.publicId, tenantId), true);
  assert.equal(
    isProductImageOwnedByTenant(image.publicId, "507f1f77bcf86cd799439012"),
    false,
  );
});

test("product creation rejects invalid image positions", () => {
  assert.equal(
    createProductSchema.safeParse({ ...productInput, images: [imageRef(5)] })
      .success,
    false,
  );
});

test("upload accepts a draft id with up to five supported images", () => {
  const files = Array.from({ length: 5 }, () => imageDataUrl);
  assert.equal(
    UploadSchema.safeParse({ draftId: "draft_123", files }).success,
    true,
  );
});

test("upload rejects a client-supplied folder", () => {
  assert.equal(
    UploadSchema.safeParse({
      draftId: "draft_123",
      files: [imageDataUrl],
      folder: "ownashop/other",
    }).success,
    false,
  );
});

test("upload rejects unsupported image formats and oversized images", () => {
  assert.equal(
    UploadSchema.safeParse({
      draftId: "draft_123",
      files: ["data:image/svg+xml;base64,PHN2Zy8+"],
    }).success,
    false,
  );
  assert.equal(
    UploadSchema.safeParse({
      draftId: "draft_123",
      files: [`data:image/jpeg;base64,${"A".repeat(6_990_512)}`],
    }).success,
    false,
  );
});

test("a variant without options validates and keeps an empty options object", async () => {
  // Regression: Mongoose minimized {} away, so the next product save (invoice
  // stock decrement) failed with "variants.0.options is required".
  const storeId = new Types.ObjectId();
  const product = new productModel({
    tenantId: new Types.ObjectId(),
    storeId,
    name: "Plain product",
    category: "provision",
    sellingUnit: "piece",
    prices: {
      retailPriceKobo: 1_000,
      semiWholesalePriceKobo: 1_000,
      bulkImporterPriceKobo: 1_000,
    },
    stockByLocation: [{ storeId, quantity: 1 }],
    unitPriceKobo: 1_000,
    quantityInStock: 1,
    variants: [
      {
        key: "default",
        prices: {
          retailPriceKobo: 1_000,
          semiWholesalePriceKobo: 1_000,
          bulkImporterPriceKobo: 1_000,
        },
        stockByLocation: [{ storeId, quantity: 1 }],
      },
    ],
  });

  await product.validate();

  const variant = product.variants[0];
  assert.deepEqual(variant.toObject().options, {});
});
