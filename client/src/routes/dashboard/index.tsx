import { useQuery } from "@tanstack/react-query";
import { ButtonLink } from "@/components/ui/button-link";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useCustomers } from "@/features/customers/api";
import { useInvoices } from "@/features/invoices/api";
import { usePaymentRangeSummary, usePayments } from "@/features/payments/api";
import { useProducts } from "@/features/products/api";
import { useStores } from "@/features/stores/api";
import { getTenantSummaryQuery } from "@/features/tenant/api";
import { formatDate, formatKobo } from "@/lib/utils";
import type { IUser, PaymentRange } from "@/types";
import {
  ArrowRightLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Package,
  Plus,
  ReceiptText,
  ShieldCheck,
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
    trendTitle: string;
    bestLabel: string;
    emptyCopy: string;
  }
> = {
  today: {
    period: "Today",
    title: "Today’s sales",
    comparison: "yesterday",
    trendTitle: "Through the day",
    bestLabel: "busiest at",
    emptyCopy: "No payments received today.",
  },
  week: {
    period: "This week",
    title: "This week’s sales",
    comparison: "last week",
    trendTitle: "Day by day",
    bestLabel: "best day",
    emptyCopy: "No payments received this week.",
  },
  month: {
    period: "This month",
    title: "This month’s sales",
    comparison: "last month",
    trendTitle: "Week by week",
    bestLabel: "best week",
    emptyCopy: "No payments received this month.",
  },
};

const isPaymentRange = (value: string | null): value is PaymentRange =>
  value !== null && (PAYMENT_RANGES as readonly string[]).includes(value);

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
  const productCount = productsQuery.data?.body.pagination.total ?? 0;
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
  const maxSeriesKobo = Math.max(1, ...series.map((point) => point.amountKobo));
  const bestPoint = series.reduce(
    (best, point) => (point.amountKobo > best.amountKobo ? point : best),
    series[0] ?? { key: "", label: "", amountKobo: 0 },
  );
  const bestPointLabel =
    bestPoint.amountKobo > 0
      ? `${copy.bestLabel} ${bestPoint.label}`
      : "no sales yet";
  const averageKobo = rangeCount > 0 ? Math.round(rangeKobo / rangeCount) : 0;
  const owedKobo = customersQuery.data?.body.summary.totalOwedKobo ?? 0;
  const invoiceSummary = invoicesQuery.data?.body.summary;
  const openInvoices = invoiceSummary?.openInvoices ?? 0;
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
        : status === "void"
          ? { label: "Cancelled", className: "bg-surface-subtle text-softGray" }
          : { label: "Owing", className: "bg-status-low-bg text-status-low" };

  const hasPayments = (paymentsQuery.data?.body.pagination.total ?? 0) > 0;
  const providerSegments = [
    {
      key: "manual",
      label: "Bank transfer",
      color: "bg-brand-forest",
      amount: byProvider?.manual ?? 0,
    },
    {
      key: "cash",
      label: "Cash",
      color: "bg-warm-ink",
      amount: byProvider?.cash ?? 0,
    },
    {
      key: "paystack",
      label: "Card / online",
      color: "bg-mainGreen text-white",
      amount: byProvider?.paystack ?? 0,
    },
  ].filter((segment) => segment.amount > 0);
  const sharePercent = (amount: number): number =>
    rangeKobo > 0 ? Math.round((amount / rangeKobo) * 100) : 0;

  return (
    <div className="container mx-auto px-4 pb-8">
      <div className="flex flex-wrap md:items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-xl font-semibold text-mainBlack lg:text-3xl">
          Welcome back
          {session ? `, ${session.name}` : ""}
        </h1>
        <div className="md:ml-auto">
          <SegmentedControl
            label="Sales period"
            onChange={chooseRange}
            options={RANGE_OPTIONS}
            value={range}
          />
        </div>
      </div>
      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {hasPayments ? (
          <>
            <section className="relative isolate col-span-full flex flex-col gap-4 overflow-hidden rounded-3xl bg-brand-forest px-6 py-8 text-white sm:px-8 sm:py-9 lg:col-span-2">
              <div className="relative flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-base font-medium text-white/90">
                    {copy.title}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-3">
                    <p className="text-[3.375rem] font-bold leading-[1.1] tracking-tight tabular-nums">
                      {formatKobo(rangeKobo)}
                    </p>
                    {rangeDelta !== null && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-medium ${
                          rangeDelta >= 0
                            ? "bg-brand-soft text-status-healthy"
                            : "bg-status-out-bg text-status-out"
                        }`}
                      >
                        <ArrowUpRight
                          aria-hidden="true"
                          className={`size-4 ${rangeDelta < 0 ? "rotate-90" : ""}`}
                        />
                        {Math.abs(rangeDelta)}% vs {copy.comparison}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-base font-medium text-white/90">
                    {rangeCount > 0
                      ? `${rangeCount} payment${rangeCount === 1 ? "" : "s"} • ${formatKobo(averageKobo)} average`
                      : "No payments in this period yet"}
                  </p>
                </div>
                <Link
                  aria-label="View payments"
                  className="grid size-12 shrink-0 place-items-center rounded-full bg-card text-brand-forest"
                  to="/dashboard/payments"
                >
                  <ArrowUpRight aria-hidden="true" className="size-5" />
                </Link>
              </div>
              <div className="relative">
                <div className="flex h-28 items-end gap-1.5">
                  {series.map((point) => (
                    <div
                      className="flex flex-1 flex-col items-center justify-end"
                      key={point.key}
                      title={`${point.label}: ${formatKobo(point.amountKobo)}`}
                    >
                      <div
                        className={`w-full rounded-t-md ${
                          point.key === currentKey ? "bg-white/70" : "bg-white/35"
                        }`}
                        style={{
                          height: `${Math.max(point.amountKobo > 0 ? 8 : 3, (point.amountKobo / maxSeriesKobo) * 100)}%`,
                        }}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex justify-between text-xs font-medium text-[#bfd2ca] sm:text-sm">
                  {series.map((point) => (
                    <span key={point.key}>{point.label}</span>
                  ))}
                </div>
              </div>
            </section>

            <aside className="col-span-full space-y-4 lg:col-span-1">
              <section className="rounded-3xl bg-surface-warm px-5 py-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-base font-medium text-warm-ink">
                      Money owed to you
                    </p>
                    <p className="mt-2 text-[2.375rem] font-bold leading-none tabular-nums text-mainBlack">
                      {formatKobo(owedKobo)}
                    </p>
                  </div>
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-warm-ink/10 text-warm-ink">
                    <ArrowUpRight aria-hidden="true" className="size-4" />
                  </span>
                </div>
                <p className="mt-3 text-sm font-medium text-warm-ink">
                  {customersQuery.data?.body.summary.openInvoices ?? 0} open
                  invoice
                  {(customersQuery.data?.body.summary.openInvoices ?? 0) === 1
                    ? ""
                    : "s"}{" "}
                  on “book me down”
                </p>
              </section>

              <section className="flex items-center gap-5 rounded-3xl border border-border-soft bg-card px-5 py-5">
                <div
                  aria-label={`${paidShare}% of billed value collected`}
                  aria-valuemax={100}
                  aria-valuemin={0}
                  aria-valuenow={paidShare}
                  className="grid size-20 shrink-0 place-items-center rounded-full"
                  role="progressbar"
                  style={{
                    background: `conic-gradient(var(--color-mainGreen) 0deg ${paidShare * 3.6}deg, var(--color-border-soft) ${paidShare * 3.6}deg 360deg)`,
                  }}
                >
                  <span className="grid size-14 place-items-center rounded-full bg-card text-base font-medium text-mainBlack">
                    {paidShare}%
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-lg font-bold text-mainBlack">
                    Paid so far
                  </p>
                  <p className="mt-1 text-sm text-softGray">
                    {Math.max(0, invoiceCount - openInvoices)} of {invoiceCount}{" "}
                    invoices cleared. {openInvoices} still waiting.
                  </p>
                </div>
              </section>
            </aside>
          </>
        ) : (
          <>
            <section className="relative isolate col-span-full flex flex-col overflow-hidden rounded-3xl bg-brand-forest px-6 py-8 text-white sm:px-8 sm:py-9 lg:col-span-2 lg:px-10">
              <svg
                aria-hidden="true"
                className="pointer-events-none absolute -right-20 -top-20 size-84 text-white/70"
                fill="none"
                viewBox="0 0 340 340"
              >
                <circle cx="170" cy="170" r="168" stroke="currentColor" />
                <circle
                  cx="170"
                  cy="170"
                  r="120"
                  stroke="currentColor"
                  strokeOpacity=".65"
                />
                <circle
                  cx="170"
                  cy="170"
                  r="72"
                  stroke="currentColor"
                  strokeOpacity=".45"
                />
              </svg>

              <div className="relative grid min-h-78 flex-1 grid-cols-1 items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(14rem,0.8fr)] md:gap-10">
                <div className="max-w-xl">
                  <p className="text-sm font-medium text-white/95">
                    {copy.title}
                  </p>
                  <p className="mt-2 text-5xl font-semibold tracking-tight tabular-nums sm:text-[3.25rem]">
                    {formatKobo(rangeKobo)}
                  </p>
                  <p className="mt-4 max-w-lg text-base leading-6 text-white/95">
                    No sales yet. Send your first invoice on WhatsApp and watch
                    the payment confirm itself.
                  </p>

                  <div className="mt-7 flex flex-col items-start gap-3 sm:flex-row sm:flex-wrap">
                    <ButtonLink
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-card px-5 text-sm font-semibold text-mainBlack transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                      type="button"
                      to="/dashboard/invoices/new"
                    >
                      <Plus aria-hidden="true" className="size-5" />
                      Create first invoice
                    </ButtonLink>
                    <button
                      className="inline-flex min-h-11 items-center justify-center rounded-full border border-white/50 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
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
                  className="mx-auto w-full max-w-60.5 rounded-3xl bg-surface-subtle p-5 text-mainBlack shadow-sm md:mx-0 md:ml-auto"
                >
                  <p className="text-xs font-medium text-softGray">
                    Preview · your first invoice
                  </p>
                  <p className="mt-2 text-base font-medium">
                    Hello {session.name.split(" ")[0]},
                  </p>
                  <div aria-hidden="true" className="mt-3 space-y-2">
                    <div className="h-2 w-11/12 rounded-full bg-border-soft" />
                    <div className="h-2 w-2/3 rounded-full bg-border-soft" />
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-dashed border-border-soft pt-2">
                    <span className="text-xs text-softGray">Total due</span>
                    <span className="text-base font-semibold">₦85,000</span>
                  </div>
                  <div className="mt-3 flex min-h-11 items-center justify-center rounded-full bg-mainGreen text-sm font-semibold text-white">
                    Pay Now
                  </div>
                </aside>
              </div>
            </section>

            <section
              aria-labelledby="setup-progress-title"
              className="w-full max-w-96 justify-self-start rounded-[2rem] border border-border-soft bg-card px-5 py-6 shadow-[0_8px_24px_rgba(31,42,36,0.06)] sm:px-6"
            >
              <div className="flex items-center gap-4">
                <div
                  aria-label={`${completedSteps} of ${SETUP_STEP_COUNT} setup steps completed`}
                  aria-valuemax={SETUP_STEP_COUNT}
                  aria-valuemin={0}
                  aria-valuenow={completedSteps}
                  className="grid size-15 shrink-0 place-items-center rounded-full"
                  role="progressbar"
                  style={{
                    background: `conic-gradient(var(--color-brand-forest) 0deg ${(completedSteps / SETUP_STEP_COUNT) * 360}deg, var(--color-border-soft) ${(completedSteps / SETUP_STEP_COUNT) * 360}deg 360deg)`,
                  }}
                >
                  <div className="grid size-12 place-items-center rounded-full bg-card text-sm font-semibold text-mainBlack">
                    {completedSteps}/{SETUP_STEP_COUNT}
                  </div>
                </div>

                <div className="min-w-0">
                  <h2
                    className="truncate text-[1.125rem] font-bold text-mainBlack"
                    id="setup-progress-title"
                  >
                    Finish setting up
                  </h2>
                  <p className="mt-1 text-sm font-medium text-softGray">
                    {remainingSteps === 0
                      ? "You're all set"
                      : `${remainingSteps} step${remainingSteps === 1 ? "" : "s"} to go`}
                  </p>
                </div>
              </div>

              <div className="mt-6 space-y-1">
                {setupSteps.map((step) => (
                  <Link
                    className="flex min-h-13 items-center gap-4 rounded-xl outline-none transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
                    key={step.label}
                    to={step.to}
                  >
                    {step.done ? (
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-forest">
                        <Check
                          aria-hidden="true"
                          className="size-4 text-white"
                          strokeWidth={3}
                        />
                      </span>
                    ) : (
                      <span className="size-7 shrink-0 rounded-full border-2 border-dashed border-softGray/60" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block text-base font-medium ${
                          step.done ? "text-softGray" : "text-mainBlack"
                        }`}
                      >
                        {step.label}
                      </span>
                      {"hint" in step && step.hint && (
                        <span className="block text-xs text-softGray">
                          {step.hint}
                        </span>
                      )}
                    </span>
                    {!step.done && (
                      <ChevronRight
                        aria-hidden="true"
                        className="mr-1 size-5 shrink-0 text-softGray/70"
                      />
                    )}
                  </Link>
                ))}
              </div>
            </section>
          </>
        )}

        <section
          aria-labelledby="sales-trend-title"
          className="col-span-full rounded-[30px] border border-border-soft bg-card p-5 sm:p-6 lg:col-span-2"
        >
          <h2
            className="text-2xl font-bold text-mainBlack"
            id="sales-trend-title"
          >
            {copy.trendTitle}
          </h2>
          <p className="mt-1 text-base font-medium tracking-tight text-softGray">
            {formatKobo(rangeKobo)} in sales • {bestPointLabel}
          </p>

          <div className="mt-6 flex items-end gap-1.5 sm:gap-2">
            {series.map((point) => {
              const isCurrent = point.key === currentKey;
              return (
                <div
                  className="flex min-w-0 flex-1 flex-col items-center gap-2"
                  key={point.key}
                >
                  <div className="flex h-40 w-full items-end justify-center">
                    <div
                      className={`w-full max-w-13.75 rounded-xl ${
                        point.amountKobo > 0
                          ? isCurrent
                            ? "bg-brand-forest"
                            : "bg-brand-forest/75"
                          : "border-[1.5px] border-dashed border-softGray/60"
                      }`}
                      style={{
                        height: `${
                          point.amountKobo > 0
                            ? Math.max(8, (point.amountKobo / maxSeriesKobo) * 100)
                            : 6
                        }%`,
                      }}
                      title={`${point.label}: ${formatKobo(point.amountKobo)}`}
                    />
                  </div>
                  <span
                    className={`w-full truncate text-center text-xs sm:text-sm ${
                      isCurrent
                        ? "font-semibold text-mainBlack"
                        : "text-softGray"
                    }`}
                  >
                    {point.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {hasPayments ? (
          <section
            aria-labelledby="how-paid-title"
            className="col-span-full flex flex-col gap-4 rounded-[30px] border border-border-soft bg-card p-5 md:col-span-2 lg:col-span-1"
          >
            <div>
              <h2
                className="text-2xl font-bold text-mainBlack"
                id="how-paid-title"
              >
                How you got paid
              </h2>
              <p className="mt-0.5 text-base font-medium tracking-tight text-softGray">
                {copy.period} • {formatKobo(rangeKobo)}
              </p>
            </div>

            {rangeKobo === 0 ? (
              <p className="text-sm text-softGray">{copy.emptyCopy}</p>
            ) : (
              <>
                <div
                  aria-label={`Payments by method, ${copy.period.toLowerCase()}`}
                  className="flex h-2.5 overflow-hidden rounded-full bg-surface-subtle"
                  role="img"
                >
                  {providerSegments.map((segment) => (
                    <div
                      className={`h-full ${segment.color}`}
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
                      <span className="flex min-w-0 items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={`size-3 shrink-0 rounded ${segment.color}`}
                        />
                        <span className="truncate text-sm font-semibold text-mainBlack">
                          {segment.label}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-6 text-sm">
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

            <div className="mt-auto flex items-center gap-3 rounded-[20px] bg-brand-soft px-4 py-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-status-healthy">
                <ShieldCheck aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0 text-sm font-semibold text-status-healthy">
                <p className="truncate">
                  {rangeCount} payment{rangeCount === 1 ? "" : "s"} verified by
                  Ownashop.
                </p>
                <p className="truncate text-sm font-normal">
                  No alert to check
                </p>
              </div>
            </div>
          </section>
        ) : (
          <section
            aria-labelledby="money-owed-title"
            className="col-span-full flex flex-col gap-3 rounded-[20px] bg-surface-warm p-5 md:col-span-2 lg:col-span-1"
          >
            <span className="grid size-10.5 w-fit place-items-center rounded-xl bg-card text-warm-ink">
              <ReceiptText aria-hidden="true" className="size-5.5" />
            </span>
            <h2
              className="text-base font-medium text-warm-ink"
              id="money-owed-title"
            >
              Money owed to you
            </h2>
            <p className="text-[2rem] font-bold leading-none tabular-nums text-mainBlack sm:text-[2.125rem]">
              {formatKobo(owedKobo)}
            </p>
            <p className="text-sm font-medium leading-5 text-warm-ink">
              When a customer pays part or asks you to “book me down”, what they
              owe is tracked here automatically.
            </p>
          </section>
        )}

        <section
          aria-labelledby="recent-invoices-title"
          className="col-span-full rounded-[30px] border border-border-soft bg-card py-5 lg:col-span-2"
        >
          <div className="flex items-center justify-between gap-3 px-5 pb-4">
            <h2
              className="text-2xl font-bold text-mainBlack"
              id="recent-invoices-title"
            >
              Recent invoices
            </h2>
            <Link
              className="text-sm font-semibold text-status-healthy"
              to="/dashboard/invoices"
            >
              View all
            </Link>
          </div>
          {recentInvoices.length === 0 ? (
            <div className="mx-5 flex flex-col items-center gap-3 rounded-2xl bg-surface-subtle px-4 py-8 text-center">
              <span className="grid size-12 place-items-center rounded-2xl bg-card text-mainGreen">
                <ReceiptText aria-hidden="true" className="size-6" />
              </span>
              <p className="text-lg font-semibold text-mainBlack">
                No invoices yet
              </p>
              <p className="max-w-sm text-sm text-softGray">
                Create an invoice, send it on WhatsApp and your customer pays
                with their own one-time account number.
              </p>
              <ButtonLink
                className="mt-1 h-11 rounded-full bg-mainGreen px-5 text-white hover:bg-mainGreen/90"
                to="/dashboard/invoices/new"
              >
                <Plus aria-hidden="true" />
                Create invoice
              </ButtonLink>
            </div>
          ) : (
            <div className="px-5">
              <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto] gap-3 border-y border-border-soft py-2 text-xs font-semibold text-softGray sm:grid">
                <span>Customer</span>
                <span>Items</span>
                <span className="text-right">Amount</span>
                <span>Status</span>
              </div>
              <ul className="divide-y divide-border-soft">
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
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto]"
                        to={`/dashboard/invoices/${encodeURIComponent(invoice._id)}`}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-brand-soft text-sm font-semibold text-mainGreen">
                            {initials}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-base font-medium text-mainBlack">
                              {invoice.customer.name}
                            </span>
                            <span className="block truncate text-xs text-softGray">
                              {invoice.number} · {formatDate(invoice.createdAt)}
                            </span>
                          </span>
                        </span>
                        <span className="hidden truncate text-sm font-semibold text-softGray sm:block">
                          {invoice.items[0]
                            ? `${invoice.items[0].name} x ${invoice.items[0].quantity}`
                            : "—"}
                          {invoice.items.length > 1
                            ? ` +${invoice.items.length - 1}`
                            : ""}
                        </span>
                        <span className="text-right text-base font-medium tabular-nums text-mainBlack">
                          {formatKobo(invoice.totalKobo)}
                        </span>
                        <span
                          className={`justify-self-end rounded-xl px-2.5 py-1 text-xs font-medium ${chip.className}`}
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
          className="col-span-full flex flex-col rounded-[30px] border border-border-soft bg-card pb-4 md:col-span-2 lg:col-span-1"
        >
          <div className="flex items-center justify-between gap-3 px-5 pb-4 pt-5">
            <h2
              className="text-2xl font-bold text-mainBlack"
              id="stock-watch-title"
            >
              Stock watch
            </h2>
            <Link
              className="text-sm font-semibold text-status-healthy"
              to="/dashboard/products"
            >
              All stock
            </Link>
          </div>
          {stockWatch.length === 0 ? (
            <div className="mx-5 flex flex-col items-center gap-3 rounded-2xl bg-surface-subtle px-4 py-8 text-center">
              <span className="grid size-12 place-items-center rounded-2xl bg-card text-warm-ink">
                <Package aria-hidden="true" className="size-6" />
              </span>
              <p className="text-lg font-semibold text-mainBlack">
                No stock to watch yet
              </p>
              <p className="max-w-xs text-sm text-softGray">
                Add products and we’ll tell you before your best sellers run
                out.
              </p>
              <ButtonLink
                className="mt-1 h-11 rounded-full border border-warm-ink/40 bg-card px-5 text-warm-ink hover:bg-surface-warm"
                to="/dashboard/products/add"
              >
                <Plus aria-hidden="true" />
                Add a product
              </ButtonLink>
            </div>
          ) : (
            <div className="flex flex-1 flex-col gap-4 px-5">
              {stockWatch.map((product) => {
                const status = product.stockStatus;
                const bar =
                  status === "out"
                    ? "bg-status-out"
                    : status === "low"
                      ? "bg-status-low"
                      : "bg-status-healthy";
                const width =
                  status === "out" ? 6 : status === "low" ? 35 : 100;
                const stock = product.stockByLocation[0];
                return (
                  <div key={product._id}>
                    <div className="flex items-end justify-between gap-3">
                      <p className="min-w-0 truncate text-base font-medium text-mainBlack">
                        {product.name}
                      </p>
                      <p
                        className={`shrink-0 text-sm font-semibold ${
                          status === "healthy"
                            ? "text-status-healthy"
                            : "text-status-low"
                        }`}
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
                      className="mt-2 h-1 w-full overflow-hidden rounded-full bg-border-soft"
                      role="img"
                    >
                      <div
                        className={`h-full rounded-full ${bar}`}
                        style={{ width: `${width}%` }}
                      />
                    </div>
                    <p className="mt-2 text-sm text-softGray">
                      {product.quantityInStock} {product.sellingUnit}
                      {product.quantityInStock === 1 ? "" : "s"} ·{" "}
                      {stock ? storeName(stock.storeId) : "No location"}
                    </p>
                  </div>
                );
              })}
              <ButtonLink
                className="mt-auto flex h-11 items-center justify-center gap-2 rounded-xl bg-amberLight text-sm font-semibold text-status-low hover:bg-surface-warm"
                to="/dashboard/transfers/move-stock"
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
