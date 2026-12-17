import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import { buildInvoicePickList, findStockBinLocation } from "./pick-list.js";

const storeA = new Types.ObjectId();
const storeB = new Types.ObjectId();

test("bin lookup prefers the sellable row and ignores other locations", () => {
  const product = {
    stockByLocation: [
      { storeId: storeA, condition: "damaged", binLocation: "Z9" },
      { storeId: storeA, condition: "new", binLocation: "  B4  " },
      { storeId: storeB, condition: "new", binLocation: "C2" },
    ],
  };
  assert.equal(findStockBinLocation(product, storeA.toString()), "B4");
  assert.equal(findStockBinLocation(product, storeB.toString()), "C2");
  assert.equal(findStockBinLocation(product, new Types.ObjectId().toString()), undefined);
});

test("variant bin lookup uses the variant's own row", () => {
  const product = {
    stockByLocation: [{ storeId: storeA, condition: "new", binLocation: "P1" }],
    variants: [
      {
        key: "Size:Small",
        stockByLocation: [{ storeId: storeA, condition: "new", binLocation: "A1" }],
      },
      {
        key: "Size:Large",
        stockByLocation: [{ storeId: storeA, condition: "new" }],
      },
    ],
  };
  assert.equal(findStockBinLocation(product, storeA.toString(), "Size:Small"), "A1");
  // A variant without a code does not fall back to the product-level row.
  assert.equal(findStockBinLocation(product, storeA.toString(), "Size:Large"), undefined);
  assert.equal(findStockBinLocation(product, storeA.toString()), "P1");
});

test("pick list merges duplicate lines, resolves bins, and walks shelves in order", () => {
  const riceId = new Types.ObjectId();
  const beansId = new Types.ObjectId();
  const soapId = new Types.ObjectId();
  const pickList = buildInvoicePickList(
    {
      storeId: storeA,
      items: [
        { productId: riceId, name: "Rice", sku: "RICE-1", quantity: 2 },
        { productId: beansId, name: "Beans", quantity: 1 },
        { productId: riceId, name: "Rice", sku: "RICE-1", quantity: 3 },
        { productId: soapId, name: "Soap", quantity: 4 },
      ],
    },
    [
      {
        _id: riceId,
        stockByLocation: [
          { storeId: storeA, condition: "new", binLocation: "B4" },
        ],
      },
      {
        _id: beansId,
        stockByLocation: [
          { storeId: storeA, condition: "new", binLocation: "A10" },
        ],
      },
      {
        _id: soapId,
        stockByLocation: [{ storeId: storeA, condition: "new" }],
      },
    ],
    { location: "Main", shop: "shop" },
  );

  assert.equal(pickList.location, "Main");
  assert.equal(pickList.storeId, storeA.toString());
  assert.deepEqual(
    pickList.items.map((item) => [item.name, item.quantity, item.binLocation]),
    [
      ["Beans", 1, "A10"],
      ["Rice", 5, "B4"],
      ["Soap", 4, null],
    ],
  );
  assert.equal(pickList.items[1]?.key, `${riceId.toString()}:`);
  assert.equal(pickList.items[1]?.sku, "RICE-1");
});

test("pick list falls back to a generic location when the store is gone", () => {
  const pickList = buildInvoicePickList(
    { storeId: storeA, items: [] },
    [],
    null,
  );
  assert.equal(pickList.location, "Main location");
  assert.equal(pickList.shop, "shop");
  assert.deepEqual(pickList.items, []);
});
