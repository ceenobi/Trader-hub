import assert from "node:assert/strict";
import { test } from "node:test";
import { lowStockAlertLines, storeLocationName } from "./low-stock-alert.js";

const noSales = {
  windowDays: 30,
  unitsSold: 0,
  perDay: 0,
  daysOfStockLeft: null,
  basis: "no_sales" as const,
};

test("store locations are named for people, never by id", () => {
  assert.equal(
    storeLocationName({
      location: "Main Shop",
      address: "12 Allen Avenue, Ikeja",
    }),
    "Main Shop · 12 Allen Avenue, Ikeja",
  );
  assert.equal(
    storeLocationName({ location: "  Warehouse  ", address: "  " }),
    "Warehouse",
  );
  assert.equal(
    storeLocationName({ location: "", address: "5 Balogun Street" }),
    "5 Balogun Street",
  );
  assert.equal(storeLocationName({}), "Unknown location");
});

test("low-stock lines carry readable location names, run-out wording and thresholds", () => {
  const lines = lowStockAlertLines([
    {
      locationName: "Main Shop · 12 Allen Avenue",
      quantity: 3,
      sellingUnit: "bag",
      estimate: noSales,
      threshold: 10,
      leadTimeDays: 2,
    },
  ]);

  assert.deepEqual(lines, [
    {
      locationName: "Main Shop · 12 Allen Avenue",
      quantity: 3,
      sellingUnit: "bag",
      runOut: "no sales in the last 30 days",
      threshold: 10,
      leadTimeDays: 2,
    },
  ]);
  assert.doesNotMatch(JSON.stringify(lines), /Location [0-9a-f]{24}/i);
});
