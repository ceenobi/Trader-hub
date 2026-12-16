import { describe, expect, it } from "vitest";
import {
  buildVariantCombinations,
  parseAxisDrafts,
} from "@/features/products/variants";

describe("product variant helpers", () => {
  it("parses axes, trimming, deduplicating values and dropping empty rows", () => {
    expect(
      parseAxisDrafts([
        { name: " Color ", valuesText: "Red, Blue, Red, , " },
        { name: "Size", valuesText: "M" },
        { name: "", valuesText: "Ignored" },
        { name: "Empty", valuesText: " , " },
      ]),
    ).toEqual([
      { name: "Color", values: ["Red", "Blue"] },
      { name: "Size", values: ["M"] },
    ]);
  });

  it("builds every combination with stable keys", () => {
    expect(
      buildVariantCombinations([
        { name: "Color", values: ["Red", "Blue"] },
        { name: "Size", values: ["S", "M"] },
      ]),
    ).toEqual([
      {
        key: "Color:Red|Size:S",
        options: { Color: "Red", Size: "S" },
      },
      {
        key: "Color:Red|Size:M",
        options: { Color: "Red", Size: "M" },
      },
      {
        key: "Color:Blue|Size:S",
        options: { Color: "Blue", Size: "S" },
      },
      {
        key: "Color:Blue|Size:M",
        options: { Color: "Blue", Size: "M" },
      },
    ]);
  });

  it("returns a single empty-key combination when no axes exist", () => {
    expect(buildVariantCombinations([])).toEqual([{ key: "", options: {} }]);
  });
});
