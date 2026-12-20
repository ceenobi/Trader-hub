import { useQuery } from "@tanstack/react-query";
import { ButtonLink } from "@/components/ui/button-link";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import StatBlock from "@/components/ui/stat-block";
import StatStrip from "@/components/ui/stat-strip";
import { useCustomers } from "@/features/customers/api";
import { useInvoices } from "@/features/invoices/api";
import { usePaymentRangeSummary, usePayments } from "@/features/payments/api";
import { useProducts } from "@/features/products/api";
import { useStores } from "@/features/stores/api";
import { getTenantSummaryQuery } from "@/features/tenant/api";
import { cn, formatDate, formatKobo } from "@/lib/utils";
import type { IUser, PaymentRange } from "@/types";
import {
  ArrowRight,
  ArrowRightLeft,
  ArrowUpRight,
  Banknote,
  Check,
  ChevronRight,
  Package,
  Plus,
  ReceiptText,
  ShieldCheck,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { Link, useOutletContext, useSearchParams } from "react-router";
import { toast } from "sonner";

const SETUP_STEP_COUNT = 6;

const PAYMENT_RANGES = ["today", "week", "month"] as const;

const RANGE_OPTIONS: ReadonlyArray<{ value: PaymentRange; label: string }> = [
  { value: "today", label: "Today" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

const RANGE_COPY: Record<
  PaymentRange,
  {
    period: string;
    title: string;
    comparison: string;
    emptyCopy: string;
  }
> = {
  today: {
    period: "Today",
    title: "Today’s sales",
    comparison: "yesterday",
    emptyCopy: "No payments received today.",
  },
  week: {
    period: "This week",
    title: "This week’s sales",
    comparison: "last week",
    emptyCopy: "No payments received this week.",
  },
  month: {
    period: "This month",
    title: "This month’s sales",
    comparison: "last month",
    emptyCopy: "No payments received this month.",
  },
};

const isPaymentRange = (value: string | null): value is PaymentRange =>
  value !== null && (PAYMENT_RANGES as readonly string[]).includes(value);

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
};

/** Compact lime area chart for the selected sales period. */
function SalesTrendChart({
  series,
  currentKey,
}: {
  series: Array<{ key: string; label: string; amountKobo: number }>;
  currentKey?: string;
}) {
  if (series.length === 0) {
    return (
      <div className="mt-5 grid min-h-44 flex-1 place-items-center rounded-xl bg-surface-subtle text-center sm:min-h-52">
        <p className="max-w-xs px-4 text-body text-softGray">
          Sales will show up here as soon as a customer pays.
        </p>
      </div>
    );
  }

  const width = 600;
  const height = 200;
  const padding = 10;
  const max = Math.max(1, ...series.map((point) => point.amountKobo));
  const pointAt = (index: number) => {
    const x =
      series.length === 1
        ? width / 2
        : padding + (index * (width - padding * 2)) / (series.length - 1);
    const y =
      height -
      padding -
      (series[index].amountKobo / max) * (height - padding * 2);
    return { x, y };
  };
  const line = series
    .map((_, index) => {
      const { x, y } = pointAt(index);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const area = `${line} L${pointAt(series.length - 1).x.toFixed(1)},${height} L${pointAt(0).x.toFixed(1)},${height} Z`;
  const currentIndex = Math.max(
    0,
    series.findIndex((point) => point.key === currentKey),
  );
  const current = pointAt(currentIndex);
  const currentXPercent = (current.x / width) * 100;
  const currentYPercent = (current.y / height) * 100;
  const labelStride = series.length > 8 ? 2 : 1;

  return (
    <div className="mt-5">
      <div className="relative h-44 sm:h-52">
        <svg
          aria-hidden="true"
          className="absolute inset-0 size-full"
          preserveAspectRatio="none"
          viewBox={`0 0 ${width} ${height}`}
        >
          <defs>
            <linearGradient id="sales-trend-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--color-lime)" stopOpacity="0.45" />
              <stop offset="100%" stopColor="var(--color-lime)" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3].map((row) => (
            <line
              key={row}
              stroke="var(--color-border-soft)"
              strokeWidth="1"
              x1={padding}
              x2={width - padding}
              y1={padding + (row * (height - padding * 2)) / 3}
              y2={padding + (row * (height - padding * 2)) / 3}
            />
          ))}
          <path d={area} fill="url(#sales-trend-fill)" />
          <path
            d={line}
            fill="none"
            stroke="var(--color-lime)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {series.map((point, index) => {
          const { x, y } = pointAt(index);
          const isCurrent = index === currentIndex;
          return (
            <span
              aria-hidden="true"
              className={cn(
                "absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card",
                isCurrent ? "size-3.5 bg-ink-950 dark:bg-lime" : "bg-lime",
              )}
              key={point.key}
              style={{
                left: `${(x / width) * 100}%`,
                top: `${(y / height) * 100}%`,
              }}
            />
          );
        })}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+14px)] rounded-lg bg-ink-950 px-2.5 py-1.5 text-center text-micro font-semibold leading-4 text-white shadow-overlay dark:bg-white dark:text-ink-950"
          style={{
            left: `${Math.min(88, Math.max(12, currentXPercent))}%`,
            top: `${currentYPercent}%`,
          }}
        >
          <span className="block text-micro font-medium text-white/65 dark:text-ink-950/65">
            {series[currentIndex].label}
          </span>
          {formatKobo(series[currentIndex].amountKobo)}
        </div>
      </div>
      <div className="relative mt-2 h-4">
        {series.map((point, index) => {
          const { x } = pointAt(index);
          return (
            <span
              className={cn(
                "absolute -translate-x-1/2 whitespace-nowrap text-micro font-medium text-softGray",
                index % labelStride !== 0 &&
                  index !== series.length - 1 &&
                  "hidden sm:inline",
                point.key === currentKey && "font-semibold text-mainBlack",
              )}
              key={point.key}
              style={{ left: `${Math.min(97, Math.max(3, (x / width) * 100))}%` }}
            >
              {point.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Placeholder for the KPI row: four tiles, snap-scrolling on phones like StatStrip. */
function KpiRowSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="-mx-4 flex gap-3 overflow-x-hidden px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:px-0 sm:pb-0 xl:grid-cols-4"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton
          className="h-40 min-w-64 rounded-2xl sm:min-w-0"
          key={index}
        />
      ))}
    </div>
  );
}

export default function Dashboard() {
  const { session } = useOutletContext() as {
    session: IUser;
  };
  const [searchParams, setSearchParams] = useSearchParams();
  const rangeParam = searchParams.get("range");
  const range: PaymentRange = isPaymentRange(rangeParam) ? rangeParam : "today";
  const copy = RANGE_COPY[range];

  const chooseRange = (next: PaymentRange) => {
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        if (next === "today") params.delete("range");
        else params.set("range", next);
        return params;
      },
      { replace: true },
    );
  };

  const storesQuery = useStores();
  const tenantQuery = useQuery(getTenantSummaryQuery());
  const productsQuery = useProducts({ limit: 4, sort: "stock", order: "asc" });
  const customersQuery = useCustomers({ limit: 1 });
  const invoicesQuery = useInvoices({ limit: 4 });
  const paymentsQuery = usePayments({ limit: 1 });
  const summaryQuery = usePaymentRangeSummary(range);

  const summary = summaryQuery.data?.body;
  const rangeKobo = summary?.rangeKobo ?? 0;
  const rangeCount = summary?.rangeCount ?? 0;
  const previousKobo = summary?.previousKobo ?? 0;
  const series = summary?.series ?? [];
  const currentKey = summary?.currentKey;
  const byProvider = summary?.byProvider;

  const stores = storesQuery.data?.body ?? [];
  const business = stores[0];
  const productSummary = productsQuery.data?.body.summary;
  const productCount = productsQuery.data?.body.pagination.total ?? 0;
  const lowStock = productSummary?.lowStock ?? 0;
  const outOfStock = productSummary?.outOfStock ?? 0;
  const customerCount = customersQuery.data?.body.pagination.total ?? 0;
  const invoiceCount = invoicesQuery.data?.body.pagination.total ?? 0;

  const setupSteps = [
    {
      label: "Business details",
      done: Boolean(business?.businessName && business?.address),
      to: "/dashboard/settings",
    },
    {
      label: "First location",
      done: stores.length > 0,
      to: "/dashboard/locations",
    },
    {
      label: "Add your products",
      done: productCount > 0,
      to: "/dashboard/products/add",
    },
    {
      label: "Add payout bank account",
      done: Boolean(tenantQuery.data?.body.payoutAccount),
      hint: "Customers transfer to this account",
      to: "/dashboard/settings/payment-methods",
    },
    {
      label: "Add your first customer",
      done: customerCount > 0,
      to: "/dashboard/customers/add",
    },
    {
      label: "Send your first invoice",
      done: invoiceCount > 0,
      to: "/dashboard/invoices/new",
    },
  ];
  const completedSteps = setupSteps.filter((step) => step.done).length;
  const remainingSteps = SETUP_STEP_COUNT - completedSteps;

  const rangeDelta =
    previousKobo > 0
      ? Math.round(((rangeKobo - previousKobo) / previousKobo) * 100)
      : null;
  const bestPoint = series.reduce(
    (best, point) => (point.amountKobo > best.amountKobo ? point : best),
    series[0] ?? { key: "", label: "", amountKobo: 0 },
  );
  const bestPointLabel =
    bestPoint.amountKobo > 0
      ? `best at ${bestPoint.label}`
      : "no sales yet";
  const owedKobo = customersQuery.data?.body.summary.totalOwedKobo ?? 0;
  const openInvoices = customersQuery.data?.body.summary.openInvoices ?? 0;
  const invoiceSummary = invoicesQuery.data?.body.summary;
  const paidShare =
    invoiceSummary && invoiceSummary.totalBilledKobo > 0
      ? Math.round(
          (invoiceSummary.totalCollectedKobo / invoiceSummary.totalBilledKobo) *
            100,
        )
      : 0;

  const recentInvoices = invoicesQuery.data?.body.items ?? [];
  const stockWatch = productsQuery.data?.body.items ?? [];
  const storeName = (storeId: string) =>
    stores.find((store) => store._id === storeId)?.store.location ?? "Location";
  const invoiceStatus = (status: string) =>
    status === "paid"
      ? { label: "Paid", className: "bg-status-healthy-bg text-status-healthy" }
      : status === "partial"
        ? { label: "Part-paid", className: "bg-brand-soft text-status-healthy" }
        : status === "carried"
          ? {
              label: "Carried forward",
              className: "bg-surface-subtle text-softGray",
            }
          : status === "void"
            ? { label: "Cancelled", className: "bg-surface-subtle text-softGray" }
            : { label: "Owing", className: "bg-status-low-bg text-status-low" };

  const hasPayments = (paymentsQuery.data?.body.pagination.total ?? 0) > 0;
  // Any of these still loading means a zero or empty state would be a lie, so
  // the KPI row waits for all of them. `hasPayments` is false while the
  // payments query is pending, hence the explicit pending checks.
  const kpiPending =
    paymentsQuery.isPending ||
    (hasPayments &&
      (summaryQuery.isPending ||
        customersQuery.isPending ||
        invoicesQuery.isPending ||
        productsQuery.isPending));
  const firstName = session?.name?.trim().split(/\s+/)[0];
  const providerSegments = [
    {
      key: "manual",
      label: "Bank transfer",
      color: "bg-ink-950 dark:bg-white",
      amount: byProvider?.manual ?? 0,
    },
    {
      key: "cash",
      label: "Cash",
      color: "bg-lime",
      amount: byProvider?.cash ?? 0,
    },
    {
      key: "paystack",
      label: "Card / online",
      color: "bg-warm-ink",
      amount: byProvider?.paystack ?? 0,
    },
  ].filter((segment) => segment.amount > 0);
  const sharePercent = (amount: number): number =>
    rangeKobo > 0 ? Math.round((amount / rangeKobo) * 100) : 0;

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
            {greeting()}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-1 text-body text-softGray">
            {copy.period}’s money, stock, and debts at a glance.
          </p>
        </div>
        <SegmentedControl
          label="Sales period"
          onChange={chooseRange}
          options={RANGE_OPTIONS}
          value={range}
        />
      </header>

      {kpiPending ? (
        <KpiRowSkeleton />
      ) : hasPayments ? (
        <StatStrip columns={4} label="Business summary">
          <StatBlock
            action={
              <Link
                aria-label="View payments"
                className="grid size-9 place-items-center rounded-full border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                to="/dashboard/payments"
              >
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </Link>
            }
            hint={
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {rangeDelta !== null && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-micro font-bold tabular-nums",
                      rangeDelta >= 0
                        ? "bg-lime text-lime-ink"
                        : "bg-status-out text-white dark:text-lime-ink",
                    )}
                  >
                    <ArrowUpRight
                      aria-hidden="true"
                      className={cn("size-3", rangeDelta < 0 && "rotate-90")}
                    />
                    {Math.abs(rangeDelta)}%
                  </span>
                )}
                <span className="text-white/65">
                  {rangeCount} payment{rangeCount === 1 ? "" : "s"} · vs{" "}
                  {copy.comparison}
                </span>
              </span>
            }
            icon={Wallet}
            label={copy.title}
            tone="brand"
            value={formatKobo(rangeKobo)}
          />

          <StatBlock
            action={
              <Link
                aria-label="View customers who owe"
                className="grid size-9 place-items-center rounded-full border border-border-soft bg-card text-mainBlack transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                to="/dashboard/customers"
              >
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </Link>
            }
            hint={
              openInvoices > 0
                ? `${openInvoices} open invoice${openInvoices === 1 ? "" : "s"} · “book me down”`
                : "Everyone has paid up"
            }
            icon={Banknote}
            label="Money owed to you"
            tone="warm"
            value={formatKobo(owedKobo)}
          />

          <StatBlock
            action={
              <Link
                aria-label="View invoices"
                className="grid size-9 place-items-center rounded-full border border-border-soft bg-card text-mainBlack transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                to="/dashboard/invoices"
              >
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </Link>
            }
            hint={`${openInvoices} awaiting payment`}
            icon={ReceiptText}
            label="Invoices"
            value={invoiceCount.toLocaleString()}
          />

          <StatBlock
            action={
              <Link
                aria-label="View stock"
                className="grid size-9 place-items-center rounded-full border border-border-soft bg-card text-mainBlack transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                to="/dashboard/products"
              >
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </Link>
            }
            hint={
              lowStock + outOfStock > 0
                ? `${outOfStock} out of stock · ${lowStock} running low`
                : "Every product is in stock"
            }
            icon={TriangleAlert}
            label="Stock alerts"
            tone={lowStock + outOfStock > 0 ? "low" : "neutral"}
            value={`${lowStock + outOfStock}`}
          />
        </StatStrip>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <section className="relative isolate col-span-full flex flex-col overflow-hidden rounded-2xl border border-ink-950 bg-ink-950 px-6 py-8 text-white shadow-card sm:px-8 sm:py-9 dark:border-chrome-border dark:bg-chrome lg:col-span-2 lg:px-10">
            <div className="relative grid flex-1 grid-cols-1 items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(13rem,0.75fr)] md:gap-10">
              <div className="max-w-xl">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-lime px-2.5 py-1 text-micro font-bold uppercase tracking-[0.08em] text-lime-ink">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-lime-ink" />
                  First sale
                </span>
                <p className="mt-5 text-caption font-medium text-white/60">
                  {copy.title}
                </p>
                <p className="mt-1 font-heading text-display-lg font-bold leading-none tracking-tight tabular-nums">
                  {formatKobo(rangeKobo)}
                </p>
                <p className="mt-4 max-w-md text-body-lg leading-6 text-white/75">
                  No sales yet. Send your first invoice on WhatsApp and watch
                  the payment confirm itself.
                </p>

                <div className="mt-7 flex flex-col items-start gap-3 sm:flex-row sm:flex-wrap">
                  <ButtonLink
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-lime px-5 text-sm font-semibold text-lime-ink transition-colors hover:bg-lime/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    to="/dashboard/invoices/new"
                  >
                    <Plus aria-hidden="true" className="size-5" />
                    Create first invoice
                  </ButtonLink>
                  <button
                    className="inline-flex min-h-11 items-center justify-center rounded-full border border-white/30 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    onClick={() =>
                      toast.info("The invoice walkthrough is coming soon.")
                    }
                    type="button"
                  >
                    See how it works
                  </button>
                </div>
              </div>

              <aside
                aria-label="Preview of your first invoice"
                className="mx-auto w-full max-w-64 rounded-2xl bg-card p-5 text-mainBlack shadow-overlay md:mx-0 md:ml-auto"
              >
                <p className="text-micro font-semibold uppercase tracking-[0.1em] text-softGray">
                  Preview · your first invoice
                </p>
                <p className="mt-2 text-base font-semibold">
                  Hello {firstName || "there"},
                </p>
                <div aria-hidden="true" className="mt-3 space-y-2">
                  <div className="h-2 w-11/12 rounded-full bg-border-soft" />
                  <div className="h-2 w-2/3 rounded-full bg-border-soft" />
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-dashed border-border-soft pt-2">
                  <span className="text-xs text-softGray">Total due</span>
                  <span className="font-heading text-base font-bold">₦85,000</span>
                </div>
                <div className="mt-3 flex min-h-11 items-center justify-center rounded-full bg-lime text-sm font-semibold text-lime-ink">
                  Pay Now
                </div>
              </aside>
            </div>
          </section>

          <section
            aria-labelledby="setup-progress-title"
            className="col-span-full rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6 lg:col-span-1"
          >
            <div className="flex items-center gap-4">
              <div
                aria-label={`${completedSteps} of ${SETUP_STEP_COUNT} setup steps completed`}
                aria-valuemax={SETUP_STEP_COUNT}
                aria-valuemin={0}
                aria-valuenow={completedSteps}
                className="grid size-16 shrink-0 place-items-center rounded-full"
                role="progressbar"
                style={{
                  background: `conic-gradient(var(--color-lime) 0deg ${(completedSteps / SETUP_STEP_COUNT) * 360}deg, var(--color-surface-subtle) ${(completedSteps / SETUP_STEP_COUNT) * 360}deg 360deg)`,
                }}
              >
                <div className="grid size-12 place-items-center rounded-full bg-card font-heading text-sm font-bold text-mainBlack">
                  {completedSteps}/{SETUP_STEP_COUNT}
                </div>
              </div>

              <div className="min-w-0">
                <h2
                  className="truncate font-heading text-lg font-bold tracking-tight text-mainBlack"
                  id="setup-progress-title"
                >
                  Finish setting up
                </h2>
                <p className="mt-0.5 text-caption font-medium text-softGray">
                  {remainingSteps === 0
                    ? "You're all set"
                    : `${remainingSteps} step${remainingSteps === 1 ? "" : "s"} to go`}
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-0.5">
              {setupSteps.map((step) => (
                <Link
                  className="flex min-h-12 items-center gap-3 rounded-xl px-2 outline-none transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring"
                  key={step.label}
                  to={step.to}
                >
                  {step.done ? (
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-lime">
                      <Check
                        aria-hidden="true"
                        className="size-3.5 text-lime-ink"
                        strokeWidth={3}
                      />
                    </span>
                  ) : (
                    <span className="size-6 shrink-0 rounded-full border-2 border-dashed border-ink-200" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block text-body font-medium",
                        step.done ? "text-softGray" : "text-mainBlack",
                      )}
                    >
                      {step.label}
                    </span>
                    {"hint" in step && step.hint && (
                      <span className="block text-micro text-softGray">
                        {step.hint}
                      </span>
                    )}
                  </span>
                  {!step.done && (
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4 shrink-0 text-ink-300"
                    />
                  )}
                </Link>
              ))}
            </div>
          </section>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <section
          aria-labelledby="sales-trend-title"
          className="flex flex-col rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6 lg:col-span-2"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                className="font-heading text-lg font-bold tracking-tight text-mainBlack"
                id="sales-trend-title"
              >
                Sales trend
              </h2>
              <p className="mt-0.5 text-caption font-medium text-softGray">
                {formatKobo(rangeKobo)} in sales · {bestPointLabel}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-surface-subtle px-2.5 py-1 text-micro font-semibold text-softGray">
              {copy.period}
            </span>
          </div>

          {summaryQuery.isPending ? (
            <Skeleton className="mt-5 h-44 flex-1 rounded-xl sm:h-52" />
          ) : rangeKobo === 0 && series.length > 0 ? (
            <div className="mt-5 grid min-h-44 flex-1 place-items-center rounded-xl bg-surface-subtle text-center sm:min-h-52">
              <p className="max-w-xs px-4 text-body text-softGray">
                {copy.emptyCopy} Send an invoice and the first line appears
                here.
              </p>
            </div>
          ) : (
            <SalesTrendChart currentKey={currentKey} series={series} />
          )}
        </section>

        <div className="flex flex-col gap-4">
          {hasPayments &&
            !invoicesQuery.isPending &&
            !customersQuery.isPending && (
            <section
              aria-labelledby="paid-so-far-title"
              className="flex items-center gap-5 rounded-2xl border border-border-soft bg-card p-5 shadow-card"
            >
              <div
                aria-label={`${paidShare}% of billed value collected`}
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={paidShare}
                className="grid size-24 shrink-0 place-items-center rounded-full"
                role="progressbar"
                style={{
                  background: `conic-gradient(var(--color-lime) 0deg ${paidShare * 3.6}deg, var(--color-surface-subtle) ${paidShare * 3.6}deg 360deg)`,
                }}
              >
                <span className="grid size-[4.5rem] place-items-center rounded-full bg-card font-heading text-lg font-bold text-mainBlack">
                  {paidShare}%
                </span>
              </div>
              <div className="min-w-0">
                <h2
                  className="font-heading text-lg font-bold tracking-tight text-mainBlack"
                  id="paid-so-far-title"
                >
                  Paid so far
                </h2>
                <p className="mt-1 text-caption text-softGray">
                  {Math.max(0, invoiceCount - openInvoices)} of {invoiceCount}{" "}
                  invoices cleared. {openInvoices} still waiting.
                </p>
                <Link
                  className="mt-2 inline-flex min-h-8 items-center gap-1 text-micro font-semibold text-mainBlack underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  to="/dashboard/invoices"
                >
                  View invoices
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
              </div>
            </section>
          )}

          <section
            aria-labelledby="how-paid-title"
            className="flex flex-1 flex-col gap-4 rounded-2xl border border-border-soft bg-card p-5 shadow-card"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  className="font-heading text-lg font-bold tracking-tight text-mainBlack"
                  id="how-paid-title"
                >
                  How you got paid
                </h2>
                <p className="mt-0.5 text-caption font-medium text-softGray">
                  {copy.period} · {formatKobo(rangeKobo)}
                </p>
              </div>
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-lime-soft text-lime-ink dark:bg-lime/15 dark:text-lime">
                <ShieldCheck aria-hidden="true" className="size-4.5" />
              </span>
            </div>

            {summaryQuery.isPending ? (
              <div aria-hidden="true" className="space-y-2.5">
                <Skeleton className="h-2.5 rounded-full" />
                <Skeleton className="h-10 rounded-xl" />
                <Skeleton className="h-10 rounded-xl" />
              </div>
            ) : rangeKobo === 0 ? (
              <p className="rounded-xl bg-surface-subtle px-4 py-5 text-body text-softGray">
                {copy.emptyCopy}
              </p>
            ) : (
              <>
                <div
                  aria-label={`Payments by method, ${copy.period.toLowerCase()}`}
                  className="flex h-2.5 overflow-hidden rounded-full bg-surface-subtle"
                  role="img"
                >
                  {providerSegments.map((segment) => (
                    <div
                      className={cn("h-full", segment.color)}
                      key={segment.key}
                      style={{ width: `${sharePercent(segment.amount)}%` }}
                    />
                  ))}
                </div>
                <ul className="space-y-2.5">
                  {providerSegments.map((segment) => (
                    <li
                      className="flex items-center justify-between gap-3"
                      key={segment.key}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-2.5 shrink-0 rounded-full",
                            segment.color,
                          )}
                        />
                        <span className="truncate text-body font-medium text-mainBlack">
                          {segment.label}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-4 text-body">
                        <span className="font-semibold tabular-nums text-mainBlack">
                          {formatKobo(segment.amount)}
                        </span>
                        <span className="w-8 text-right font-medium tabular-nums text-softGray">
                          {sharePercent(segment.amount)}%
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <p className="mt-auto flex items-center gap-2 border-t border-border-soft pt-3 text-micro font-medium text-softGray">
              <Check
                aria-hidden="true"
                className="size-3.5 shrink-0 text-status-healthy"
                strokeWidth={3}
              />
              {rangeCount > 0
                ? `${rangeCount} payment${rangeCount === 1 ? "" : "s"} verified by Ownashop. No alert to check.`
                : "Payments you record will be verified here."}
            </p>
          </section>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section
          aria-labelledby="recent-invoices-title"
          className="rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6 lg:col-span-2"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2
                className="font-heading text-lg font-bold tracking-tight text-mainBlack"
                id="recent-invoices-title"
              >
                Recent invoices
              </h2>
              <p className="mt-0.5 text-caption font-medium text-softGray">
                What customers owe you right now
              </p>
            </div>
            <Link
              className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-border-soft bg-card px-3 text-micro font-semibold text-mainBlack transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              to="/dashboard/invoices"
            >
              View all
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>

          {invoicesQuery.isPending ? (
            <div aria-hidden="true" className="mt-4 space-y-2">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton className="h-14 rounded-xl" key={index} />
              ))}
            </div>
          ) : recentInvoices.length === 0 ? (
            <div className="mt-4 flex flex-col items-center gap-3 rounded-xl bg-surface-subtle px-4 py-8 text-center">
              <span className="grid size-12 place-items-center rounded-xl bg-lime text-lime-ink">
                <ReceiptText aria-hidden="true" className="size-6" />
              </span>
              <p className="font-heading text-base font-bold text-mainBlack">
                No invoices yet
              </p>
              <p className="max-w-sm text-body text-softGray">
                Create an invoice, send it on WhatsApp and your customer pays
                with their own one-time account number.
              </p>
              <ButtonLink
                className="mt-1 h-11 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
                to="/dashboard/invoices/new"
              >
                <Plus aria-hidden="true" />
                Create invoice
              </ButtonLink>
            </div>
          ) : (
            <div className="mt-4">
              <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto] gap-3 border-b border-border-soft px-2 pb-2 text-micro font-semibold uppercase tracking-[0.08em] text-softGray sm:grid">
                <span>Customer</span>
                <span>Items</span>
                <span className="text-right">Amount</span>
                <span>Status</span>
              </div>
              <ul className="divide-y divide-border-soft/70">
                {recentInvoices.map((invoice) => {
                  const chip = invoiceStatus(invoice.status);
                  const initials = invoice.customer.name
                    .split(" ")
                    .map((part) => part[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase();
                  return (
                    <li key={invoice._id}>
                      <Link
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-surface-subtle/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto]"
                        to={`/dashboard/invoices/${encodeURIComponent(invoice._id)}`}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-lime-soft font-heading text-caption font-bold text-lime-ink dark:bg-lime/15 dark:text-lime">
                            {initials}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-body font-semibold text-mainBlack">
                              {invoice.customer.name}
                            </span>
                            <span className="block truncate text-micro text-softGray">
                              {invoice.number} · {formatDate(invoice.createdAt)}
                            </span>
                          </span>
                        </span>
                        <span className="hidden truncate text-caption font-medium text-softGray sm:block">
                          {invoice.items[0]
                            ? `${invoice.items[0].name} x ${invoice.items[0].quantity}`
                            : "—"}
                          {invoice.items.length > 1
                            ? ` +${invoice.items.length - 1}`
                            : ""}
                        </span>
                        <span className="text-right text-body font-semibold tabular-nums text-mainBlack">
                          {formatKobo(invoice.totalKobo)}
                        </span>
                        <span
                          className={cn(
                            "justify-self-end rounded-full px-2.5 py-1 text-micro font-semibold",
                            chip.className,
                          )}
                        >
                          {chip.label}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        <section
          aria-labelledby="stock-watch-title"
          className="flex flex-col rounded-2xl border border-border-soft bg-card p-5 shadow-card lg:col-span-1"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2
                className="font-heading text-lg font-bold tracking-tight text-mainBlack"
                id="stock-watch-title"
              >
                Stock watch
              </h2>
              <p className="mt-0.5 text-caption font-medium text-softGray">
                Lowest stock across locations
              </p>
            </div>
            <Link
              className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-border-soft bg-card px-3 text-micro font-semibold text-mainBlack transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              to="/dashboard/products"
            >
              All stock
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>

          {productsQuery.isPending || storesQuery.isPending ? (
            <div aria-hidden="true" className="mt-4 flex flex-1 flex-col gap-4">
              {Array.from({ length: 3 }, (_, index) => (
                <div className="space-y-2" key={index}>
                  <Skeleton className="h-4 w-2/3 rounded-full" />
                  <Skeleton className="h-1.5 rounded-full" />
                  <Skeleton className="h-3 w-1/2 rounded-full" />
                </div>
              ))}
            </div>
          ) : stockWatch.length === 0 ? (
            <div className="mt-4 flex flex-col items-center gap-3 rounded-xl bg-surface-subtle px-4 py-8 text-center">
              <span className="grid size-12 place-items-center rounded-xl bg-surface-warm text-warm-ink">
                <Package aria-hidden="true" className="size-6" />
              </span>
              <p className="font-heading text-base font-bold text-mainBlack">
                No stock to watch yet
              </p>
              <p className="max-w-xs text-body text-softGray">
                Add products and we’ll tell you before your best sellers run
                out.
              </p>
              <ButtonLink
                className="mt-1 h-11 rounded-full border border-border-soft bg-card px-5 text-warm-ink hover:bg-surface-warm"
                to="/dashboard/products/add"
                variant="outline"
              >
                <Plus aria-hidden="true" />
                Add a product
              </ButtonLink>
            </div>
          ) : (
            <div className="mt-4 flex flex-1 flex-col gap-4">
              {stockWatch.map((product) => {
                const status = product.stockStatus;
                const bar =
                  status === "out"
                    ? "bg-status-out"
                    : status === "low"
                      ? "bg-status-low"
                      : "bg-lime";
                const width =
                  status === "out" ? 6 : status === "low" ? 35 : 100;
                const stock = product.stockByLocation[0];
                return (
                  <div key={product._id}>
                    <div className="flex items-end justify-between gap-3">
                      <p className="min-w-0 truncate text-body font-semibold text-mainBlack">
                        {product.name}
                      </p>
                      <p
                        className={cn(
                          "shrink-0 text-micro font-semibold",
                          status === "healthy"
                            ? "text-status-healthy"
                            : status === "low"
                              ? "text-status-low"
                              : "text-status-out",
                        )}
                      >
                        {status === "out"
                          ? "Out of stock"
                          : status === "low"
                            ? "Running low"
                            : "Healthy"}
                      </p>
                    </div>
                    <div
                      aria-label={`${product.name} stock level`}
                      className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                      role="img"
                    >
                      <div
                        className={cn("h-full rounded-full", bar)}
                        style={{ width: `${width}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-micro text-softGray">
                      {product.quantityInStock} {product.sellingUnit}
                      {product.quantityInStock === 1 ? "" : "s"} ·{" "}
                      {stock ? storeName(stock.storeId) : "No location"}
                    </p>
                  </div>
                );
              })}
              <ButtonLink
                className="mt-auto flex h-11 items-center justify-center gap-2 rounded-full border border-border-soft bg-card text-sm font-semibold text-mainBlack hover:bg-muted"
                to="/dashboard/transfers/move-stock"
                variant="outline"
              >
                <ArrowRightLeft aria-hidden="true" className="size-4" />
                Move stock from warehouse
              </ButtonLink>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
