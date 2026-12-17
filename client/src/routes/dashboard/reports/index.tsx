import { useSearchParams } from "react-router";
import {
  BarChart3,
  Download,
  Receipt,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import StatBlock from "@/components/ui/stat-block";
import StatStrip from "@/components/ui/stat-strip";
import { useProfitReport } from "@/features/reports/api";
import { API_BASE_URL } from "@/lib/api";
import { formatDate, formatKobo } from "@/lib/utils";
import type { PaymentRange, ProfitGroup } from "@/types";

const RANGE_OPTIONS: ReadonlyArray<{ value: PaymentRange; label: string }> = [
  { value: "today", label: "Today" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

const isPaymentRange = (value: string | null): value is PaymentRange =>
  value === "today" || value === "week" || value === "month";

function GroupTable({
  caption,
  groups,
  emptyText,
}: {
  caption: string;
  groups: ProfitGroup[];
  emptyText: string;
}) {
  if (groups.length === 0) {
    return (
      <p className="rounded-2xl bg-surface-subtle p-4 text-sm text-softGray">
        {emptyText}
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border-soft text-left text-xs text-softGray">
            <th className="py-2 pr-3 font-medium" scope="col">
              Name
            </th>
            <th className="py-2 pr-3 text-right font-medium" scope="col">
              Units
            </th>
            <th className="py-2 pr-3 text-right font-medium" scope="col">
              Revenue
            </th>
            <th className="py-2 pr-3 text-right font-medium" scope="col">
              Profit
            </th>
            <th className="py-2 text-right font-medium" scope="col">
              Margin
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-soft">
          {groups.map((group) => (
            <tr key={group.id}>
              <th
                className="max-w-56 truncate py-2.5 pr-3 text-left font-medium text-mainBlack"
                scope="row"
                title={group.label}
              >
                {group.label}
              </th>
              <td className="py-2.5 pr-3 text-right tabular-nums text-softGray">
                {group.units.toLocaleString()}
              </td>
              <td className="py-2.5 pr-3 text-right tabular-nums text-softGray">
                {formatKobo(group.revenueKobo)}
              </td>
              <td
                className={`py-2.5 pr-3 text-right font-medium tabular-nums ${
                  group.profitKobo < 0 ? "text-status-out" : "text-mainBlack"
                }`}
              >
                {formatKobo(group.profitKobo)}
              </td>
              <td className="py-2.5 text-right tabular-nums text-softGray">
                {group.marginPercent === null
                  ? "no cost"
                  : `${group.marginPercent}%`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Reports() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rangeParam = searchParams.get("range");
  const range: PaymentRange = isPaymentRange(rangeParam)
    ? rangeParam
    : "month";
  const reportQuery = useProfitReport(range);
  const report = reportQuery.data?.body;

  const chooseRange = (next: PaymentRange) => {
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        if (next === "month") params.delete("range");
        else params.set("range", next);
        return params;
      },
      { replace: true },
    );
  };

  const totals = report?.totals;
  const uncostedRevenue =
    totals !== undefined
      ? totals.revenueKobo - totals.costedRevenueKobo
      : 0;

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
            Profit report
          </h1>
          <p className="mt-1 text-body text-softGray">
            Profit per sale, using the cost recorded when each invoice was
            issued.
          </p>
        </div>
        <SegmentedControl
          label="Report period"
          onChange={chooseRange}
          options={RANGE_OPTIONS}
          value={range}
        />
      </header>

      <section
        aria-labelledby="export-title"
        className="flex flex-wrap items-center gap-3 rounded-2xl border border-border-soft bg-card p-4 shadow-card"
      >
        <div className="min-w-0 flex-1">
          <h2
            className="font-heading text-title font-bold tracking-tight text-mainBlack"
            id="export-title"
          >
            Spreadsheet export
          </h2>
          <p className="mt-0.5 text-caption text-softGray">
            The selected period as CSV, for Excel or Google Sheets.
          </p>
        </div>
        {(["invoices", "payments"] as const).map((dataset) => (
          <Button
            className="h-11 rounded-full"
            key={dataset}
            nativeButton={false}
            render={
              <a
                href={`${API_BASE_URL}/reports/export?dataset=${dataset}&range=${range}`}
              />
            }
            variant="outline"
          >
            <Download aria-hidden="true" />
            {dataset === "invoices" ? "Invoices" : "Payments"} CSV
          </Button>
        ))}
      </section>

      {reportQuery.isPending ? (
        <div
          aria-hidden="true"
          className="h-64 animate-pulse rounded-2xl bg-surface-subtle"
        />
      ) : reportQuery.isError || !report ? (
        <section
          className="rounded-2xl border border-status-out/30 bg-status-out-bg p-6 text-sm text-status-out"
          role="alert"
        >
          Could not load the profit report. Cost and profit are visible to
          owners and managers only.
        </section>
      ) : (
        <>
          <StatStrip className="lg:grid-cols-4" columns={4} label="Profit summary">
            <StatBlock
              hint={`${formatDate(report.from)} – ${formatDate(report.to)}`}
              icon={Wallet}
              label="Profit"
              tone={
                totals && totals.profitKobo < 0 ? "negative" : "healthy"
              }
              value={formatKobo(totals?.profitKobo ?? 0)}
            />
            <StatBlock
              hint="Of the revenue that had a cost"
              icon={
                (totals?.marginPercent ?? 0) < 0 ? TrendingDown : TrendingUp
              }
              label="Margin"
              tone={
                totals && (totals.marginPercent ?? 0) < 0
                  ? "negative"
                  : "neutral"
              }
              value={
                totals?.marginPercent === null || totals?.marginPercent === undefined
                  ? "no cost"
                  : `${totals.marginPercent}%`
              }
            />
            <StatBlock
              hint={
                uncostedRevenue > 0
                  ? `${formatKobo(uncostedRevenue)} without a cost`
                  : "Every line had a cost"
              }
              icon={BarChart3}
              label="Revenue"
              tone="brand"
              value={formatKobo(totals?.revenueKobo ?? 0)}
            />
            <StatBlock
              hint={`${(totals?.units ?? 0).toLocaleString()} units sold`}
              icon={Receipt}
              label="Invoices"
              tone="neutral"
              value={(totals?.invoiceCount ?? 0).toLocaleString()}
            />
          </StatStrip>

          {uncostedRevenue > 0 && (
            <p className="rounded-2xl bg-amberLight px-4 py-3 text-sm text-warm-ink">
              Some lines were issued before a cost price was recorded, so they
              count in revenue but not in profit or margin. Set a cost price on
              those products to include them.
            </p>
          )}

          <section
            aria-labelledby="profit-by-location"
            className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6"
          >
            <div>
              <h2
                className="font-heading text-title font-bold tracking-tight text-mainBlack"
                id="profit-by-location"
              >
                By location
              </h2>
              <p className="mt-0.5 text-caption text-softGray">
                Which shop or warehouse is making the money.
              </p>
            </div>
            <GroupTable
              caption="Profit by location"
              emptyText="No sales in this period yet."
              groups={report.byStore}
            />
          </section>

          <section
            aria-labelledby="profit-by-product"
            className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6"
          >
            <div>
              <h2
                className="font-heading text-title font-bold tracking-tight text-mainBlack"
                id="profit-by-product"
              >
                By product
              </h2>
              <p className="mt-0.5 text-caption text-softGray">
                Where the money comes from, most profitable first.
              </p>
            </div>
            <GroupTable
              caption="Profit by product"
              emptyText="No sales in this period yet."
              groups={report.byProduct}
            />
          </section>

          <section
            aria-labelledby="profit-by-customer"
            className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6"
          >
            <div>
              <h2
                className="font-heading text-title font-bold tracking-tight text-mainBlack"
                id="profit-by-customer"
              >
                By customer
              </h2>
              <p className="mt-0.5 text-caption text-softGray">
                Which customers are worth the credit.
              </p>
            </div>
            <GroupTable
              caption="Profit by customer"
              emptyText="No sales in this period yet."
              groups={report.byCustomer}
            />
          </section>
        </>
      )}
    </div>
  );
}
