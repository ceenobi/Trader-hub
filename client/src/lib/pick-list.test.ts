import { describe, expect, it } from "vitest";
import {
  filterPickItems,
  matchPickScan,
  pickListStorageKey,
  pickProgress,
  reconcilePickedKeys,
} from "./pick-list";
import type { PickListItem } from "@/types";

const items: PickListItem[] = [
  {
    key: "p1:",
    productId: "p1",
    variantKey: null,
    name: "Rice",
    sku: "RICE-5KG",
    quantity: 2,
    binLocation: "B4",
  },
  {
    key: "p2:Size:Large",
    productId: "p2",
    variantKey: "Size:Large",
    name: "Shirt",
    sku: null,
    quantity: 1,
    binLocation: "A1",
  },
];

describe("pick list helpers", () => {
  it("namespaces stored picks per document", () => {
    expect(pickListStorageKey("invoice:abc")).toBe(
      "ownashop:pick-list:invoice:abc",
    );
  });

  it("drops stale or duplicate stored keys", () => {
    expect(reconcilePickedKeys(["p1:", "gone", "p1:"], items)).toEqual(["p1:"]);
  });

  it("counts progress against the current items", () => {
    expect(pickProgress(items, [])).toEqual({ picked: 0, total: 2 });
    expect(pickProgress(items, ["p1:", "stale"])).toEqual({
      picked: 1,
      total: 2,
    });
  });

  it("matches a scanned SKU exactly, ignoring case and spaces", () => {
    expect(matchPickScan("  rice-5kg ", items)?.key).toBe("p1:");
    expect(matchPickScan("RICE", items)).toBeUndefined();
    expect(matchPickScan("", items)).toBeUndefined();
  });

  it("filters by name, SKU, variant, or shelf", () => {
    expect(filterPickItems("", items)).toHaveLength(2);
    expect(filterPickItems("large", items).map((item) => item.key)).toEqual([
      "p2:Size:Large",
    ]);
    expect(filterPickItems("b4", items).map((item) => item.key)).toEqual([
      "p1:",
    ]);
    expect(filterPickItems("rice-5", items).map((item) => item.key)).toEqual([
      "p1:",
    ]);
  });
});
