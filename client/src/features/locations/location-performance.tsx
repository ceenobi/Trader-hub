import { AlertTriangle, BarChart3 } from "lucide-react";
import { useLocationPerformance } from "@/features/stores/api";
import { runOutLabel } from "@/lib/run-out";
import { formatKobo } from "@/lib/utils";

const formatDay = (date?: string): string =>
  date
    ? new Date(`${date}T00:00:00`).toLocaleDateString("en-NG", {
        day: "numeric",
        month: "short",
      })
    : "";

const deltaLabel = (current: number, previous: number): string | null => {
  if (previous <= 0) return null;
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return "same as before";
  return `${percent > 0 ? "+" : ""}${percent}% vs previous 30 days`;
};

export default function LocationPerformance({ storeId }: { storeId: string }) {
  const performanceQuery = useLocationPerformance(storeId);
  const performance = performanceQuery.data?.body;

  if (performanceQuery.isPending) {
    return (
      <div
        aria-hidden="true"
        className="h-56 animate-pulse rounded-2xl bg-surface-subtle"
      />
    );
  }

  if (performanceQuery.isError || !performance) {
    return (
      <p className="rounded-2xl bg-status-out-bg p-4 text-sm text-status-out" role="alert">
        Could not load this location’s sales performance.
      </p>
    );
  }

  const { totals, previous, daily, products } = performance;
  const topProducts = products
    .filter((product) => product.unitsSold > 0)
    .slice(0, 8);
  const maxDaily = Math.max(1, ...daily.map((day) => day.unitsSold));
  const unitsDelta = deltaLabel(totals.unitsSold, previous.unitsSold);
  const revenueDelta = deltaLabel(totals.revenueKobo, previous.revenueKobo);

  return (
    <section
      aria-labelledby="location-performance-title"
      className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            className="font-heading text-title font-bold tracking-tight text-mainBlack"
            id="location-performance-title"
          >
            Sales performance
          </h2>
          <p className="mt-0.5 text-caption text-softGray">
            Last {performance.windowDays} days at this location, from issued
            invoices.
          </p>
        </div>
        {performance.atRiskCount > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-status-low-bg px-3 py-1 text-xs font-medium text-status-low">
            <AlertTriangle aria-hidden="true" className="size-3.5" />
            {performance.atRiskCount} product
            {performance.atRiskCount === 1 ? "" : "s"} may run out
          </span>
        )}
      </div>

      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-2xl bg-surface-subtle p-3">
          <dt className="text-xs text-softGray">Units sold</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums text-mainBlack">
            {totals.unitsSold.toLocaleString()}
          </dd>
          {unitsDelta && (
            <p className="text-xs text-softGray">{unitsDelta}</p>
          )}
        </div>
        <div className="rounded-2xl bg-surface-subtle p-3">
          <dt className="text-xs text-softGray">Revenue</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums text-mainBlack">
            {formatKobo(totals.revenueKobo)}
          </dd>
          {revenueDelta && (
            <p className="text-xs text-softGray">{revenueDelta}</p>
          )}
        </div>
        <div className="rounded-2xl bg-surface-subtle p-3">
          <dt className="text-xs text-softGray">Invoices</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums text-mainBlack">
            {totals.invoiceCount.toLocaleString()}
          </dd>
          <p className="text-xs text-softGray">
            {previous.invoiceCount} before that
          </p>
        </div>
      </dl>

      <div>
        <div
          aria-label={`Units sold per day over the last ${performance.windowDays} days`}
          className="flex h-24 items-end gap-0.5 rounded-xl bg-surface-subtle p-2"
          role="img"
        >
          {daily.map((day) => (
            <div
              className={`min-w-0 flex-1 rounded-t ${
                day.unitsSold > 0 ? "bg-primary text-primary-foreground" : "bg-border-soft"
              }`}
              key={day.date}
              style={{
                height: `${Math.max(day.unitsSold > 0 ? 4 : 2, (day.unitsSold / maxDaily) * 100)}%`,
              }}
              title={`${day.date}: ${day.unitsSold} sold, ${formatKobo(day.revenueKobo)}`}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-micro text-softGray">
          <span>{formatDay(daily[0]?.date)}</span>
          <span>{formatDay(daily[daily.length - 1]?.date)}</span>
        </div>
      </div>

      {topProducts.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-surface-subtle px-4 py-6 text-center">
          <BarChart3 aria-hidden="true" className="size-7 text-softGray" />
          <p className="mt-2 text-sm font-medium text-mainBlack">
            Nothing sold here yet
          </p>
          <p className="mt-1 max-w-sm text-xs leading-5 text-softGray">
            Products appear here once they are sold on an invoice from this
            location.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <caption className="sr-only">
              Best-selling products at this location in the last{" "}
              {performance.windowDays} days
            </caption>
            <thead>
              <tr className="border-b border-border-soft text-left text-xs text-softGray">
                <th className="py-2 pr-3 font-medium" scope="col">
                  Product
                </th>
                <th className="py-2 pr-3 text-right font-medium" scope="col">
                  Sold
                </th>
                <th className="py-2 pr-3 text-right font-medium" scope="col">
                  Revenue
                </th>
                <th className="py-2 pr-3 text-right font-medium" scope="col">
                  In stock
                </th>
                <th className="py-2 text-right font-medium" scope="col">
                  Run-out
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-soft">
              {topProducts.map((product) => {
                const runOut = runOutLabel(product);
                const urgent =
                  product.basis === "velocity" &&
                  product.daysOfStockLeft !== null &&
                  product.daysOfStockLeft <= 7;
                return (
                  <tr key={product.productId}>
                    <th
                      className="max-w-48 truncate py-2.5 pr-3 font-medium text-mainBlack"
                      scope="row"
                    >
                      {product.name}
                    </th>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-mainBlack">
                      {product.unitsSold.toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-softGray">
                      {formatKobo(product.revenueKobo)}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-softGray">
                      {product.quantity.toLocaleString()}
                    </td>
                    <td
                      className={`py-2.5 text-right text-xs font-medium ${
                        urgent ? "text-status-low" : "text-softGray"
                      }`}
                    >
                      {runOut}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
