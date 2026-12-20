import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allocatePaymentKobo,
  computeInvoiceTotals,
  invoiceBalanceKobo,
  nextInvoiceStatus,
  summarizeAllocation,
  resolveProfilePriceKobo,
  resolveQuantityPriceKobo,
} from "./invoice.js";

test("invoice totals use agreed prices, clamp the discount, and add the carried balance", () => {
  const totals = computeInvoiceTotals({
    items: [
      { catalogueUnitPriceKobo: 10_000, unitPriceKobo: 9_000, quantity: 2 },
      { catalogueUnitPriceKobo: 5_000, unitPriceKobo: 5_000, quantity: 1 },
    ],
    discountKobo: 3_000,
    carriedBalanceKobo: 7_500,
  });

  assert.equal(totals.subtotalKobo, 23_000);
  assert.equal(totals.discountKobo, 3_000);
  assert.equal(totals.totalKobo, 27_500);

  const clamped = computeInvoiceTotals({
    items: [{ catalogueUnitPriceKobo: 1_000, unitPriceKobo: 1_000, quantity: 1 }],
    discountKobo: 9_999,
  });
  assert.equal(clamped.discountKobo, 1_000);
  assert.equal(clamped.totalKobo, 0);
});

test("allocations settle the oldest invoice first and return the surplus", () => {
  const { allocations, surplusKobo } = allocatePaymentKobo(
    [
      { id: "old", balanceKobo: 5_000 },
      { id: "newer", balanceKobo: 8_000 },
      { id: "paid", balanceKobo: 0 },
    ],
    10_000,
  );

  assert.deepEqual(allocations, [
    { id: "old", amountKobo: 5_000 },
    { id: "newer", amountKobo: 5_000 },
  ]);
  assert.equal(surplusKobo, 0);

  const overpaid = allocatePaymentKobo([{ id: "only", balanceKobo: 2_000 }], 3_500);
  assert.equal(overpaid.surplusKobo, 1_500);
});

test("quantity breaks pick the highest qualifying minimum", () => {
  const priceBreaks = [
    { minimumQuantity: 6, unitPriceKobo: 850 },
    { minimumQuantity: 2, unitPriceKobo: 950 },
  ];

  assert.equal(
    resolveQuantityPriceKobo({ basePriceKobo: 1_000, priceBreaks, quantity: 1 }),
    1_000,
  );
  assert.equal(
    resolveQuantityPriceKobo({ basePriceKobo: 1_000, priceBreaks, quantity: 5 }),
    950,
  );
  assert.equal(
    resolveQuantityPriceKobo({ basePriceKobo: 1_000, priceBreaks, quantity: 6 }),
    850,
  );
});

test("customer profiles fall back to retail when a price is missing", () => {
  assert.equal(
    resolveProfilePriceKobo({
      retailPriceKobo: 1_000,
      semiWholesalePriceKobo: 900,
      profile: "semiWholesale",
    }),
    900,
  );
  assert.equal(
    resolveProfilePriceKobo({
      retailPriceKobo: 1_000,
      profile: "bulkImporter",
    }),
    1_000,
  );
});

test("invoice status reflects what has been paid and what was carried out", () => {
  assert.equal(
    nextInvoiceStatus({ totalKobo: 10_000, amountPaidKobo: 0 }),
    "sent",
  );
  assert.equal(
    nextInvoiceStatus({ totalKobo: 10_000, amountPaidKobo: 4_000 }),
    "partial",
  );
  assert.equal(
    nextInvoiceStatus({ totalKobo: 10_000, amountPaidKobo: 10_000 }),
    "paid",
  );

  // Fully moved to a newer bill, or settled partly by payment and partly by carry.
  assert.equal(
    nextInvoiceStatus({
      totalKobo: 10_000,
      amountPaidKobo: 0,
      carriedOutKobo: 10_000,
    }),
    "carried",
  );
  assert.equal(
    nextInvoiceStatus({
      totalKobo: 10_000,
      amountPaidKobo: 4_000,
      carriedOutKobo: 6_000,
    }),
    "carried",
  );
  // A reversed payment reopens only the part that was not carried away.
  assert.equal(
    nextInvoiceStatus({
      totalKobo: 10_000,
      amountPaidKobo: 0,
      carriedOutKobo: 6_000,
    }),
    "sent",
  );
  assert.equal(
    invoiceBalanceKobo({
      totalKobo: 10_000,
      amountPaidKobo: 0,
      carriedOutKobo: 6_000,
    }),
    4_000,
  );
  assert.equal(
    invoiceBalanceKobo({
      totalKobo: 10_000,
      amountPaidKobo: 4_000,
      carriedOutKobo: 6_000,
    }),
    0,
  );
});

test("a replayed payment is summarized from its stored allocations", () => {
  // Full settlement: the surplus is zero.
  assert.deepEqual(
    summarizeAllocation(10_000, [{ amountKobo: 10_000 }]),
    { allocatedKobo: 10_000, surplusKobo: 0 },
  );
  // Spread over two bills.
  assert.deepEqual(
    summarizeAllocation(10_000, [
      { amountKobo: 6_000 },
      { amountKobo: 3_000 },
    ]),
    { allocatedKobo: 9_000, surplusKobo: 1_000 },
  );
  // Never negative, even if the stored allocations exceed the amount.
  assert.deepEqual(summarizeAllocation(1_000, [{ amountKobo: 2_000 }]), {
    allocatedKobo: 2_000,
    surplusKobo: 0,
  });
});
