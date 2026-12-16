import assert from "node:assert/strict";
import { test } from "node:test";
import { lowStockAlertHtml, storeLocationName } from "./low-stock-alert.js";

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

test("low-stock email lists location names and escapes trader-entered text", () => {
  const html = lowStockAlertHtml({
    productName: "Rice & <Beans>",
    locations: [
      {
        locationName: "Main Shop · 12 Allen Avenue",
        quantity: 3,
        sellingUnit: "bag",
        estimate: noSales,
        threshold: 10,
        leadTimeDays: 2,
      },
    ],
  });

  assert.match(html, /<strong>Rice &amp; &lt;Beans&gt;<\/strong> needs attention\./);
  assert.match(
    html,
    /<li><strong>Main Shop · 12 Allen Avenue<\/strong>: 3 left \(no sales in the last 30 days, threshold 10, restock takes 2 days\)<\/li>/,
  );
  assert.doesNotMatch(html, /Location [0-9a-f]{24}/i);
});
