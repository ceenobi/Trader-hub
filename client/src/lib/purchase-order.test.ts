import { describe, expect, it } from "vitest";
import {
  buildReceiptLines,
  nairaToKobo,
  purchaseOrderProgressPercent,
  resolvePurchaseUnitCostKobo,
  summarizePurchaseOrderLines,
} from "./purchase-order";
import type { ProductListItem } from "@/types";

const product = {
  _id: "p1",
  name: "Rice",
  costPriceKobo: 150_000,
  variants: [
    { key: "default", prices: {}, stockByLocation: [], costPriceKobo: 140_000 },
    { key: "Size:Large", prices: {}, stockByLocation: [], costPriceKobo: 160_000 },
  ],
} as unknown as ProductListItem;

describe("purchase order helpers", () => {
  it("converts naira strings to kobo and ignores bad input", () => {
    expect(nairaToKobo("12.5")).toBe(1250);
    expect(nairaToKobo("")).toBe(0);
    expect(nairaToKobo("-3")).toBe(0);
    expect(nairaToKobo("abc")).toBe(0);
  });

  it("falls back from variant cost to product cost", () => {
    expect(resolvePurchaseUnitCostKobo(product, "Size:Large")).toBe(160_000);
    expect(resolvePurchaseUnitCostKobo(product, "default")).toBe(140_000);
    expect(resolvePurchaseUnitCostKobo(product, "missing")).toBe(140_000);
    expect(
      resolvePurchaseUnitCostKobo(
        { ...product, variants: [] } as unknown as ProductListItem,
        "",
      ),
    ).toBe(150_000);
  });

  it("sums line totals and units", () => {
    expect(
      summarizePurchaseOrderLines([
        { quantity: 3, unitCostKobo: 500 },
        { quantity: 2, unitCostKobo: 1000 },
      ]),
    ).toEqual({ subtotalKobo: 3500, totalUnits: 5 });
  });

  it("caps progress between 0 and 100", () => {
    expect(purchaseOrderProgressPercent(10, 4)).toBe(40);
    expect(purchaseOrderProgressPercent(10, 20)).toBe(100);
    expect(purchaseOrderProgressPercent(0, 5)).toBe(0);
  });

  it("builds receipts from filled lines only", () => {
    const lines = [
      { quantity: 5, receivedQuantity: 1 },
      { quantity: 2, receivedQuantity: 0 },
    ];
    expect(buildReceiptLines(lines, { 0: "4" })).toEqual({
      success: true,
      items: [{ index: 0, quantity: 4 }],
    });
    expect(buildReceiptLines(lines, { 0: "4", 1: "2" })).toEqual({
      success: true,
      items: [
        { index: 0, quantity: 4 },
        { index: 1, quantity: 2 },
      ],
    });
    expect(buildReceiptLines(lines, {})).toEqual({
      success: false,
      message: "Enter at least one quantity received.",
    });
  });

  it("rejects over-receiving, already-complete lines and bad numbers", () => {
    const lines = [{ quantity: 2, receivedQuantity: 1 }];
    expect(buildReceiptLines(lines, { 0: "2" })).toEqual({
      success: false,
      message: "Only 1 left to receive on that line.",
    });
    expect(buildReceiptLines(lines, { 0: "0.5" })).toEqual({
      success: false,
      message: "Received quantities must be whole numbers above zero.",
    });
    expect(
      buildReceiptLines([{ quantity: 2, receivedQuantity: 2 }], { 0: "1" }),
    ).toEqual({
      success: false,
      message: "That line is already fully received.",
    });
  });
});
