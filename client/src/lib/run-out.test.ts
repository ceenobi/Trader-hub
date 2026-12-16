import { describe, expect, it } from "vitest";
import { runOutLabel } from "./run-out";

describe("runOutLabel", () => {
  it("falls back when a row is unavailable", () => {
    expect(runOutLabel()).toBe("Unavailable");
  });

  it("explains missing or insufficient sales history", () => {
    expect(
      runOutLabel({
        productId: "p1",
        name: "Ankara",
        sellingUnit: "yard",
        unitsSold: 0,
        revenueKobo: 0,
        quantity: 10,
        perDay: 0,
        daysOfStockLeft: null,
        basis: "no_sales",
      }),
    ).toBe("No sales");
    expect(
      runOutLabel({
        productId: "p1",
        name: "Ankara",
        sellingUnit: "yard",
        unitsSold: 1,
        revenueKobo: 1000,
        quantity: 10,
        perDay: 0,
        daysOfStockLeft: null,
        basis: "too_few_sales",
      }),
    ).toBe("Not enough sales");
    expect(
      runOutLabel({
        productId: "p1",
        name: "Ankara",
        sellingUnit: "yard",
        unitsSold: 12,
        revenueKobo: 1000,
        quantity: 10,
        perDay: 0.4,
        daysOfStockLeft: null,
        basis: "velocity",
      }),
    ).toBe("Not enough sales");
  });

  it("formats singular and plural days left", () => {
    expect(
      runOutLabel({
        productId: "p1",
        name: "Ankara",
        sellingUnit: "yard",
        unitsSold: 12,
        revenueKobo: 1000,
        quantity: 10,
        perDay: 0.4,
        daysOfStockLeft: 1,
        basis: "velocity",
      }),
    ).toBe("1 day left");
    expect(
      runOutLabel({
        productId: "p1",
        name: "Ankara",
        sellingUnit: "yard",
        unitsSold: 12,
        revenueKobo: 1000,
        quantity: 10,
        perDay: 0.4,
        daysOfStockLeft: 25,
        basis: "velocity",
      }),
    ).toBe("25 days left");
  });
});
