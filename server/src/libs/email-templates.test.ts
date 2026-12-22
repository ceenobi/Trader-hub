import assert from "node:assert/strict";
import { test } from "node:test";
import { lowStockAlertTemplate, verifyAccountTemplate } from "./email-templates.js";

test("email templates carry the Ownashop wordmark, not OjaHub", () => {
  const html = verifyAccountTemplate("123456");
  assert.match(html, /<title>Verify your email \| Ownashop<\/title>/);
  // The letterhead wordmark.
  assert.match(html, /Ownashop<\/td>/);
  assert.doesNotMatch(html, /Oja\s*<[^>]*>\s*Hub/i);
  assert.doesNotMatch(html, /OjaHub/i);
});

test("email templates use the Ink & Lime theme", () => {
  const html = verifyAccountTemplate("123456");
  // Lime is the accent; the old blue theme must not come back.
  assert.match(html, /#c9f227/);
  assert.doesNotMatch(html, /#1769e0|#15243a|#f3f5f8/i);
  // The one-time code is the hero of a verification email.
  assert.match(html, /letter-spacing:10px;color:#14170f;text-align:center;">123456<\/td>/);
});

test("low-stock email lists location names and escapes trader-entered text", () => {
  const html = lowStockAlertTemplate({
    productName: "Rice & <Beans>",
    dashboardLink: "https://app.ownashop.com/dashboard/products",
    locations: [
      {
        locationName: "Main Shop · 12 Allen Avenue",
        quantity: 3,
        sellingUnit: "bag",
        estimate: {
          windowDays: 30,
          unitsSold: 0,
          perDay: 0,
          daysOfStockLeft: null,
          basis: "no_sales",
        },
        threshold: 10,
        leadTimeDays: 2,
      },
    ],
  });

  assert.match(html, /Rice &amp; &lt;Beans&gt;/);
  assert.doesNotMatch(html, /<Beans>/);
  assert.match(html, /Main Shop · 12 Allen Avenue/);
  assert.match(html, /3 bag left · no sales in the last 30 days/);
  assert.match(html, /Threshold 10 · restock takes 2 days/);
  assert.doesNotMatch(html, /Location [0-9a-f]{24}/i);
});
