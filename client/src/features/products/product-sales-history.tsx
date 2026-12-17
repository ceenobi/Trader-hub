import { BarChart3 } from "lucide-react";
import { useProductSales } from "./api";
import { formatKobo } from "@/lib/utils";

const formatDayLabel = (date: string): string =>
  new Date(`${date}T00:00:00`).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
  });

const formatQuantity = (quantity: number): string => quantity.toLocaleString();

/** Keeps a slow mover readable: 0.4/day, not 0.04. */
const formatRate = (perDay: number): string =>
  perDay < 1 ? perDay.toFixed(2) : perDay.toFixed(1);

export default function ProductSalesHistory({
  productId,
  locationNames,
}: {
  productId: string;
  locationNames?: Map<string, string>;
}) {
  const salesQuery = useProductSales(productId);
  const sales = salesQuery.data?.body;

  if (salesQuery.isPending) {
    return (
      <div
        aria-hidden="true"
        className="h-40 animate-pulse rounded-2xl bg-surface-subtle"
      />
    );
  }

  if (salesQuery.isError) {
    return (
      <p className="text-sm text-destructive" role="alert">
        Could not load this product’s sales history.
      </p>
    );
  }

  if (!sales || sales.totals.quantity === 0) {
    return (
      <div className="flex min-h-36 flex-col items-center justify-center rounded-2xl bg-surface-subtle px-4 py-6 text-center">
        <BarChart3 aria-hidden="true" className="size-7 text-softGray" />
        <p className="mt-2 text-sm font-medium text-mainBlack">
          No sales yet
        </p>
        <p className="mt-1 max-w-sm text-xs leading-5 text-softGray">
          Sales appear here as soon as this product is sold on an invoice.
        </p>
      </div>
    );
  }

  const maxDaily = Math.max(1, ...sales.daily.map((day) => day.quantity));
  const lastWeekQuantity = sales.daily
    .slice(-7)
    .reduce((total, day) => total + day.quantity, 0);
  const firstDay = sales.daily[0];
  const lastDay = sales.daily[sales.daily.length - 1];

  return (
    <div className="space-y-4">
      {sales.velocity.basis === "velocity" &&
      sales.velocity.daysOfStockLeft !== null ? (
        <div
          className={`rounded-2xl p-3 ${
            sales.velocity.daysOfStockLeft <= 7
              ? "bg-status-low-bg"
              : "bg-surface-subtle"
          }`}
        >
          <p className="text-sm font-semibold text-mainBlack">
            {sales.velocity.daysOfStockLeft === 0
              ? "Out of stock at the current rate"
              : `About ${sales.velocity.daysOfStockLeft} day${
                  sales.velocity.daysOfStockLeft === 1 ? "" : "s"
                } of stock left`}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-softGray">
            Selling {formatRate(sales.velocity.perDay)} a day over the last{" "}
            {sales.velocity.windowDays} days, across{" "}
            {formatQuantity(sales.velocity.totalQuantity)} in stock.
          </p>
          {sales.velocity.byStore.length > 1 && (
            <ul className="mt-2 space-y-1 text-xs text-softGray">
              {sales.velocity.byStore.map((store) => (
                <li
                  className="flex items-center justify-between gap-2"
                  key={store.storeId}
                >
                  <span className="truncate">
                    {locationNames?.get(store.storeId) ?? "Location"}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {store.daysOfStockLeft === null
                      ? `${formatQuantity(store.quantity)} in stock`
                      : `${formatQuantity(store.quantity)} · about ${
                          store.daysOfStockLeft
                        } day${store.daysOfStockLeft === 1 ? "" : "s"}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="rounded-2xl bg-surface-subtle p-3 text-xs leading-5 text-softGray">
          {sales.velocity.basis === "no_sales"
            ? "No sales in the last 30 days, so there is no run-out estimate yet."
            : "Not enough sales yet to estimate how long the stock will last."}
        </p>
      )}

      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div className="min-w-0">
          <dt className="text-xs text-softGray">Last 7 days</dt>
          <dd className="mt-0.5 truncate font-semibold text-mainBlack">
            {lastWeekQuantity} sold
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-softGray">All-time units</dt>
          <dd className="mt-0.5 truncate font-semibold text-mainBlack">
            {sales.totals.quantity}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-softGray">Revenue</dt>
          <dd className="mt-0.5 truncate font-semibold text-mainBlack">
            {formatKobo(sales.totals.revenueKobo)}
          </dd>
        </div>
      </dl>

      <div>
        <div
          aria-label={`Daily sales for the last ${sales.windowDays} days`}
          className="flex h-28 items-end gap-0.5 rounded-xl bg-surface-subtle p-2"
          role="img"
        >
          {sales.daily.map((day) => (
            <div
              className={`min-w-0 flex-1 rounded-t ${
                day.quantity > 0 ? "bg-primary text-primary-foreground" : "bg-border-soft"
              }`}
              key={day.date}
              style={{
                height: `${Math.max(day.quantity > 0 ? 4 : 2, (day.quantity / maxDaily) * 100)}%`,
              }}
              title={`${formatDayLabel(day.date)}: ${day.quantity} sold`}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[0.7rem] text-softGray">
          <span>{formatDayLabel(firstDay.date)}</span>
          <span>Last {sales.windowDays} days</span>
          <span>{formatDayLabel(lastDay.date)}</span>
        </div>
      </div>

      {sales.recent.length > 0 && (
        <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft">
          {sales.recent.map((sale) => (
            <li
              className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
              key={`${sale.invoiceId}-${sale.createdAt}`}
            >
              <span className="min-w-0">
                <span className="block truncate font-medium text-mainBlack">
                  {sale.number} · {sale.quantity} sold
                </span>
                <span className="block truncate text-xs text-softGray">
                  {sale.customerName} · {formatDayLabel(sale.createdAt.slice(0, 10))}
                </span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-mainBlack">
                {formatKobo(sale.lineTotalKobo)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
