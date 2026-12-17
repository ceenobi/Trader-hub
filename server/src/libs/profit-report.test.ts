import assert from "node:assert/strict";
import test from "node:test";
import {
  buildProfitReport,
  marginPercent,
  type ProfitGroupRow,
} from "./profit-report.js";

const row = (
  id: string,
  overrides: Partial<ProfitGroupRow> = {},
): ProfitGroupRow => ({
  id,
  label: id,
  units: 1,
  revenueKobo: 10_000,
  costedRevenueKobo: 10_000,
  costKobo: 6_000,
  profitKobo: 4_000,
  invoiceCount: 1,
  ...overrides,
});

test("margin is profit over costed revenue, and null without revenue", () => {
  assert.equal(marginPercent(4_000, 10_000), 40);
  assert.equal(marginPercent(-1_000, 10_000), -10);
  assert.equal(marginPercent(0, 0), null);
});

test("totals sum product rows and use the distinct invoice count", () => {
  const report = buildProfitReport(
    [
      row("a", { profitKobo: 4_000 }),
      row("b", { profitKobo: 1_000, costedRevenueKobo: 5_000, revenueKobo: 5_000 }),
    ],
    [row("c")],
    3,
  );
  assert.equal(report.totals.profitKobo, 5_000);
  assert.equal(report.totals.revenueKobo, 15_000);
  assert.equal(report.totals.invoiceCount, 3, "one invoice with two products counts once");
  assert.equal(report.totals.marginPercent, 33);
});

test("uncosted revenue is kept but never lowers the margin", () => {
  const report = buildProfitReport(
    [
      row("a", { revenueKobo: 10_000, costedRevenueKobo: 10_000, profitKobo: 4_000 }),
      // No cost snapshot on this line: revenue only.
      row("b", {
        revenueKobo: 90_000,
        costedRevenueKobo: 0,
        costKobo: 0,
        profitKobo: 0,
      }),
    ],
    [],
    2,
  );
  assert.equal(report.totals.revenueKobo, 100_000);
  assert.equal(report.totals.costedRevenueKobo, 10_000);
  assert.equal(report.totals.marginPercent, 40);
});

test("groups are sorted by profit and carry their own margin", () => {
  const report = buildProfitReport(
    [row("low", { profitKobo: 100 }), row("high", { profitKobo: 3_000 })],
    [row("customer", { profitKobo: -500, costedRevenueKobo: 10_000 })],
    2,
  );
  assert.deepEqual(
    report.byProduct.map((group) => group.id),
    ["high", "low"],
  );
  assert.equal(report.byCustomer[0]?.marginPercent, -5);
});

test("store rows keep their label, sort by profit, and carry a margin", () => {
  const report = buildProfitReport([row("a")], [], 1, [
    row("shop", { label: "Balogun shop", profitKobo: 2_000 }),
    row("warehouse", { label: "Apapa warehouse", profitKobo: -500 }),
  ]);
  assert.equal(report.byStore.length, 2);
  assert.equal(report.byStore[0].label, "Balogun shop");
  assert.equal(report.byStore[0].marginPercent, 20);
  assert.equal(report.byStore[1].marginPercent, -5);
});
