import { describe, expect, it } from "vitest";
import {
  buildCancellationLines,
  buildPurchaseOrderShareMessage,
  buildReceiptLines,
  buildReturnLines,
  nairaToKobo,
  purchaseOrderPrefillPath,
  purchaseOrderProgressPercent,
  resolvePurchaseUnitCostKobo,
  summarizePurchaseOrderLines,
} from "./purchase-order";
import type { ProductListItem, RestockSuggestion } from "@/types";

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

  it("ignores cancelled quantities when validating receipts", () => {
    expect(
      buildReceiptLines(
        [{ quantity: 5, receivedQuantity: 2, cancelledQuantity: 3 }],
        { 0: "1" },
      ),
    ).toEqual({
      success: false,
      message: "That line is already fully received.",
    });
    expect(
      buildReceiptLines(
        [{ quantity: 5, receivedQuantity: 2, cancelledQuantity: 1 }],
        { 0: "2" },
      ),
    ).toEqual({ success: true, items: [{ index: 0, quantity: 2 }] });
  });

  it("builds return lines capped by received stock", () => {
    const lines = [
      { receivedQuantity: 4, returnedQuantity: 1 },
      { receivedQuantity: 0, returnedQuantity: 0 },
    ];
    expect(buildReturnLines(lines, { 0: "2" })).toEqual({
      success: true,
      items: [{ index: 0, quantity: 2 }],
    });
    expect(buildReturnLines(lines, {})).toEqual({
      success: false,
      message: "Enter at least one quantity to return.",
    });
    expect(buildReturnLines(lines, { 0: "4" })).toEqual({
      success: false,
      message: "Only 3 left to return on that line.",
    });
    expect(buildReturnLines(lines, { 1: "1" })).toEqual({
      success: false,
      message: "That line has no received stock left to return.",
    });
    expect(buildReturnLines(lines, { 0: "0.5" })).toEqual({
      success: false,
      message: "Returned quantities must be whole numbers above zero.",
    });
  });

  it("builds cancellation lines capped by unreceived stock", () => {
    const lines = [
      { quantity: 10, receivedQuantity: 4, cancelledQuantity: 2 },
      { quantity: 2, receivedQuantity: 0 },
    ];
    expect(buildCancellationLines(lines, { 0: "2", 1: "1" })).toEqual({
      success: true,
      items: [
        { index: 0, quantity: 2 },
        { index: 1, quantity: 1 },
      ],
    });
    expect(buildCancellationLines(lines, {})).toEqual({
      success: false,
      message: "Enter at least one quantity to cancel.",
    });
    expect(buildCancellationLines(lines, { 0: "5" })).toEqual({
      success: false,
      message: "Only 4 left to cancel on that line.",
    });
    expect(buildCancellationLines(lines, { 1: "3" })).toEqual({
      success: false,
      message: "Only 2 left to cancel on that line.",
    });
    expect(buildCancellationLines(lines, { 0: "0" })).toEqual({
      success: false,
      message: "Cancelled quantities must be whole numbers above zero.",
    });
  });

  it("builds a WhatsApp order message with lines, total and note", () => {
    const message = buildPurchaseOrderShareMessage({
      reference: "PO-0004",
      store: { _id: "s1", location: "Main", shop: "shop" },
      items: [
        {
          productId: "p1",
          variantKey: null,
          name: "Rice",
          sku: null,
          quantity: 10,
          receivedQuantity: 0,
          returnedQuantity: 0,
          returnableQuantity: 0,
          cancelledQuantity: 0,
          remainingQuantity: 10,
          unitCostKobo: 150_000,
          lineTotalKobo: 1_500_000,
          binLocation: null,
        },
      ],
      subtotalKobo: 1_500_000,
      expectedAt: "2026-12-20T12:00:00.000Z",
      note: "Deliver before Friday",
    });
    expect(message).toContain("Purchase order PO-0004");
    expect(message).toContain("Deliver to: Main");
    expect(message).toContain("1. Rice — 10 × ₦1,500 = ₦15,000");
    expect(message).toContain("Total: ₦15,000");
    expect(message).toContain("Expected: 20 December 2026");
    expect(message).toContain("Note: Deliver before Friday");
  });

  it("builds prefill links from restock suggestions", () => {
    const suggestion: RestockSuggestion = {
      productId: "64b000000000000000000001",
      productName: "Beans",
      sellingUnit: "bag",
      storeId: "64b000000000000000000002",
      location: "Main",
      quantity: 0,
      threshold: 10,
      leadTimeDays: 7,
      daysOfStockLeft: null,
      perDay: 0,
      basis: "no_sales",
      reason: "out_of_stock",
      incomingQuantity: 0,
      suggestedQuantity: 20,
      unitCostKobo: 50_000,
      lastSupplier: { supplierId: "64b000000000000000000003", name: "Lagos Wholesale" },
    };
    const path = purchaseOrderPrefillPath(suggestion);
    const url = new URL(path, "https://ownashop.test");
    expect(url.pathname).toBe("/dashboard/purchase-orders/new");
    expect(url.searchParams.get("productId")).toBe(suggestion.productId);
    expect(url.searchParams.get("storeId")).toBe(suggestion.storeId);
    expect(url.searchParams.get("quantity")).toBe("20");
    expect(url.searchParams.get("supplierId")).toBe(
      "64b000000000000000000003",
    );
    expect(url.searchParams.get("unitCost")).toBe("500");

    const withoutSupplier = purchaseOrderPrefillPath({
      ...suggestion,
      unitCostKobo: 0,
      lastSupplier: undefined,
    });
    const bare = new URL(withoutSupplier, "https://ownashop.test");
    expect(bare.searchParams.has("supplierId")).toBe(false);
    expect(bare.searchParams.has("unitCost")).toBe(false);
  });
});
