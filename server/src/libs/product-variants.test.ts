import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import { createProductSchema, updateProductSchema } from "./validations.js";
import {
  buildVariantCombinations,
  deriveProductSummaries,
  type ProductVariant,
} from "../services/product.service.js";

const axes = [
  { name: "Size", values: ["Small", "Large"] },
  { name: "Color", values: ["Red", "Blue"] },
];

const storeId = new Types.ObjectId();
const baseVariant = {
  prices: {
    retailPriceKobo: 1000,
    semiWholesalePriceKobo: 800,
    bulkImporterPriceKobo: 600,
  },
  priceBreaks: [],
  stockByLocation: [{ storeId: storeId.toString(), quantity: 5 }],
};

test("variant combinations cover the axis cartesian product", () => {
  const combinations = buildVariantCombinations(axes);
  assert.equal(combinations.length, 4);
  assert.deepEqual(combinations.map((item) => item.key), [
    "Size:Small|Color:Red",
    "Size:Small|Color:Blue",
    "Size:Large|Color:Red",
    "Size:Large|Color:Blue",
  ]);
});

test("product summaries use the first variant's prices and total stock", () => {
  const variants: ProductVariant[] = [
    {
      ...baseVariant,
      key: "Size:Small|Color:Red",
      options: { Size: "Small", Color: "Red" },
      stockByLocation: [{ storeId, quantity: 5 }],
    },
    {
      ...baseVariant,
      key: "Size:Large|Color:Red",
      options: { Size: "Large", Color: "Red" },
      prices: {
        retailPriceKobo: 2000,
        semiWholesalePriceKobo: 2000,
        bulkImporterPriceKobo: 2000,
      },
      stockByLocation: [{ storeId, quantity: 7 }],
    },
  ];

  const summaries = deriveProductSummaries(variants, [storeId]);
  assert.equal(summaries.prices.retailPriceKobo, 1000);
  assert.equal(summaries.unitPriceKobo, 1000);
  assert.equal(summaries.quantityInStock, 12);
  assert.equal(summaries.stockByLocation[0].quantity, 12);
});

test("damaged stock is reported separately and excluded from sellable totals", () => {
  const variants = [
    {
      ...baseVariant,
      key: "default",
      options: {},
      stockByLocation: [
        { storeId, quantity: 8, condition: "new" as const },
        { storeId, quantity: 3, condition: "damaged" as const },
      ],
    },
  ];

  const summaries = deriveProductSummaries(variants, [storeId]);
  assert.equal(summaries.quantityInStock, 8);
  assert.equal(summaries.damagedQuantity, 3);
  assert.deepEqual(
    summaries.stockByLocation.map((stock) => [stock.condition, stock.quantity]),
    [
      ["new", 8],
      ["damaged", 3],
    ],
  );
});

test("create accepts variants, update accepts partial variant edits", () => {
  const variants = buildVariantCombinations(axes).map((combination) => ({
    ...combination,
    ...baseVariant,
  }));
  const payload = {
    name: "Ankara",
    category: "fabrics",
    sellingUnit: "yard",
    variantAxes: axes,
    variants,
  };

  assert.equal(createProductSchema.safeParse(payload).success, true);
  assert.equal(
    updateProductSchema.safeParse({ variants }).success,
    true,
  );
});

test("shelf and bin codes are validated and carried into product summaries", () => {
  const productInput = {
    name: "Rice",
    category: "foodstuff",
    sellingUnit: "bag",
    prices: { retailPriceKobo: 1000 },
    priceBreaks: [],
    stockByLocation: [{ storeId: storeId.toString(), quantity: 3 }],
  };
  const parsed = createProductSchema.safeParse({
    ...productInput,
    stockByLocation: [
      { storeId: storeId.toString(), quantity: 3, binLocation: "  A3  " },
    ],
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.stockByLocation?.[0]?.binLocation, "A3");
  }
  assert.equal(
    createProductSchema.safeParse({
      ...productInput,
      stockByLocation: [
        {
          storeId: storeId.toString(),
          quantity: 3,
          binLocation: "x".repeat(41),
        },
      ],
    }).success,
    false,
  );

  const variants = [
    {
      ...baseVariant,
      key: "default",
      options: {},
      stockByLocation: [
        { storeId, quantity: 4, condition: "new" as const, binLocation: "B2" },
        { storeId, quantity: 1, condition: "damaged" as const },
      ],
    },
  ];
  const summaries = deriveProductSummaries(variants, [storeId]);
  const newRow = summaries.stockByLocation.find(
    (stock) => stock.condition === "new",
  );
  assert.equal(newRow?.binLocation, "B2");
});

test("variant validation rejects too many combinations and duplicate values", () => {
  assert.equal(
    createProductSchema.safeParse({
      name: "Ankara",
      category: "fabrics",
      sellingUnit: "yard",
      variantAxes: [
        { name: "Size", values: Array.from({ length: 11 }, (_, i) => `v${i}`) },
      ],
      variants: [],
    }).success,
    false,
  );
  assert.equal(
    createProductSchema.safeParse({
      name: "Ankara",
      category: "fabrics",
      sellingUnit: "yard",
      variantAxes: [{ name: "Size", values: ["Small", "small"] }],
      variants: [],
    }).success,
    false,
  );
});
