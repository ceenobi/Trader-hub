export type ProfitGroupRow = {
  id: string;
  label: string;
  units: number;
  revenueKobo: number;
  /** Revenue of the lines that had a cost snapshot at issue time. */
  costedRevenueKobo: number;
  costKobo: number;
  profitKobo: number;
  invoiceCount: number;
};

export type ProfitGroup = ProfitGroupRow & {
  /** Profit as a share of costed revenue; null when nothing was costed. */
  marginPercent: number | null;
};

export type ProfitReport = {
  totals: {
    units: number;
    revenueKobo: number;
    costedRevenueKobo: number;
    costKobo: number;
    profitKobo: number;
    marginPercent: number | null;
    invoiceCount: number;
  };
  byProduct: ProfitGroup[];
  byCustomer: ProfitGroup[];
  byStore: ProfitGroup[];
};

export const marginPercent = (
  profitKobo: number,
  revenueKobo: number,
): number | null =>
  revenueKobo > 0 ? Math.round((profitKobo / revenueKobo) * 100) : null;

const withMargin = (rows: ProfitGroupRow[]): ProfitGroup[] =>
  [...rows]
    .sort(
      (a, b) =>
        b.profitKobo - a.profitKobo || a.label.localeCompare(b.label),
    )
    .map((row) => ({
      ...row,
      marginPercent: marginPercent(row.profitKobo, row.costedRevenueKobo),
    }));

/**
 * Combines the per-product, per-customer and per-location aggregation rows
 * into one report. Totals come from the product rows (every line belongs to
 * exactly one product), so nothing is double counted. `invoiceCount` is the
 * number of distinct invoices in the window, passed in because an invoice with
 * several products appears in several product rows.
 */
export const buildProfitReport = (
  productRows: ProfitGroupRow[],
  customerRows: ProfitGroupRow[],
  invoiceCount: number,
  storeRows: ProfitGroupRow[] = [],
): ProfitReport => {
  const totals = productRows.reduce(
    (sum, row) => ({
      units: sum.units + row.units,
      revenueKobo: sum.revenueKobo + row.revenueKobo,
      costedRevenueKobo: sum.costedRevenueKobo + row.costedRevenueKobo,
      costKobo: sum.costKobo + row.costKobo,
      profitKobo: sum.profitKobo + row.profitKobo,
    }),
    {
      units: 0,
      revenueKobo: 0,
      costedRevenueKobo: 0,
      costKobo: 0,
      profitKobo: 0,
    },
  );

  return {
    totals: {
      ...totals,
      invoiceCount,
      marginPercent: marginPercent(
        totals.profitKobo,
        totals.costedRevenueKobo,
      ),
    },
    byProduct: withMargin(productRows),
    byCustomer: withMargin(customerRows),
    byStore: withMargin(storeRows),
  };
};
