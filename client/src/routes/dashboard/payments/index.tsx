import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, CircleCheck, HandCoins, Search, Wallet, X } from "lucide-react";
import { useSearchParams } from "react-router";
import DataTable, { type DataTableColumn } from "@/components/ui/data-table";
import EmptyState from "@/components/ui/empty-state";
import { FormSelect } from "@/components/ui/form-select";
import LocationFilter from "@/components/ui/location-filter";
import { Input } from "@/components/ui/input";
import StatBlock from "@/components/ui/stat-block";
import StatStrip from "@/components/ui/stat-strip";
import { usePayments } from "@/features/payments/api";
import { useDefaultStoreId } from "@/features/stores/api";
import { PAYMENT_STATUS_CLASSES, PAYMENT_STATUS_LABELS } from "@/lib/status";
import { formatDate, formatKobo } from "@/lib/utils";
import type { PaymentListItem, PaymentProvider, PaymentStatus } from "@/types";

const PROVIDER_LABELS: Record<PaymentProvider, string> = {
  paystack: "Paystack",
  cash: "Cash",
  manual: "Transfer",
};

const STATUS_OPTIONS = [
  { name: "All statuses", id: "all" },
  { name: "Succeeded", id: "succeeded" },
  { name: "Pending", id: "pending" },
  { name: "Failed", id: "failed" },
  { name: "Reversed", id: "reversed" },
];

const PROVIDER_OPTIONS = [
  { name: "All methods", id: "all" },
  { name: "Paystack", id: "paystack" },
  { name: "Cash", id: "cash" },
  { name: "Transfer", id: "manual" },
];

const dayStart = (value: string): string =>
  new Date(`${value}T00:00:00`).toISOString();
const dayEnd = (value: string): string =>
  new Date(`${value}T23:59:59.999`).toISOString();

function PaymentCard({ payment }: { payment: PaymentListItem }) {
  return (
    <div className="space-y-3 rounded-2xl border border-border-soft bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-mainBlack">
            {payment.invoice?.number ?? payment.reference}
          </p>
          <p className="truncate text-caption text-ink-500">
            {payment.invoice?.customerName ?? "Customer"} ·{" "}
            {PROVIDER_LABELS[payment.provider]}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-micro font-medium ${PAYMENT_STATUS_CLASSES[payment.status]}`}
        >
          {PAYMENT_STATUS_LABELS[payment.status]}
        </span>
      </div>
      <div className="flex items-end justify-between border-t border-border-soft pt-2">
        <span className="flex flex-col">
          <span className="font-semibold tabular-nums text-mainBlack">
            {formatKobo(payment.amountKobo)}
          </span>
          {payment.refundedKobo > 0 && (
            <span className="text-caption text-status-out">
              {formatKobo(payment.refundedKobo)} refunded
            </span>
          )}
        </span>
        <span className="text-caption text-ink-500">
          {formatDate(payment.paidAt ?? payment.createdAt)}
        </span>
      </div>
    </div>
  );
}

export default function Payments() {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get("q") ?? "";
  const status = searchParams.get("status") ?? "";
  const provider = searchParams.get("method") ?? "";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);
  const pageSize = Math.max(1, Number(searchParams.get("size") ?? 10) || 10);
  // "all" is an explicit choice; no param means the main location applies.
  const storeIdParam = searchParams.get("storeId");
  const { storesQuery, defaultStoreId } = useDefaultStoreId();
  const effectiveStoreId =
    storeIdParam === "all" ? "" : (storeIdParam ?? defaultStoreId);

  const [searchInput, setSearchInput] = useState(search);
  const debounceRef = useRef<number | null>(null);

  const setParams = (
    patch: Record<string, string | number | undefined>,
    resetPage = true,
  ) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === "") next.delete(key);
      else next.set(key, String(value));
    }
    if (resetPage) next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const onSearchChange = (value: string) => {
    setSearchInput(value);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(
      () => setParams({ q: value.trim() || undefined }),
      250,
    );
  };

  useEffect(
    () => () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    },
    [],
  );

  const paymentsQuery = usePayments(
    {
      search: search || undefined,
      status: (status as PaymentStatus) || undefined,
      provider: (provider as PaymentProvider) || undefined,
      storeId: effectiveStoreId || undefined,
      from: from ? dayStart(from) : undefined,
      to: to ? dayEnd(to) : undefined,
      page,
      limit: pageSize,
    },
    // Wait for the store list so the first request already carries the main
    // location instead of briefly listing every location.
    { enabled: !storesQuery.isPending },
  );

  const payments = paymentsQuery.data?.body.items ?? [];
  const summary = paymentsQuery.data?.body.summary;
  const pagination = paymentsQuery.data?.body.pagination;
  const hasFilters = Boolean(
    search || status || provider || storeIdParam || from || to,
  );

  const columns = useMemo<DataTableColumn<PaymentListItem>[]>(
    () => [
      {
        id: "payment",
        header: "Payment",
        cell: ({ row }) => (
          <div className="flex min-w-40 flex-col">
            <span className="truncate font-semibold text-mainBlack">
              {row.original.invoice?.number ?? row.original.reference}
            </span>
            <span className="truncate text-xs text-softGray">
              {row.original.invoice?.customerName ?? "Customer"} ·{" "}
              {row.original.reference}
            </span>
          </div>
        ),
      },
      {
        id: "date",
        header: "Date",
        cell: ({ row }) => (
          <span className="text-sm text-mainBlack">
            {formatDate(row.original.paidAt ?? row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "method",
        header: "Method",
        cell: ({ row }) => (
          <span className="text-sm text-mainBlack">
            {PROVIDER_LABELS[row.original.provider]}
          </span>
        ),
      },
      {
        id: "amount",
        header: () => <span className="block text-right">Amount</span>,
        cell: ({ row }) => (
          <span className="block text-right">
            <span className="block font-semibold tabular-nums text-mainBlack">
              {formatKobo(row.original.amountKobo)}
            </span>
            {row.original.refundedKobo > 0 && (
              <span className="block text-caption text-status-out">
                {formatKobo(row.original.refundedKobo)} refunded
              </span>
            )}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => (
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${PAYMENT_STATUS_CLASSES[row.original.status]}`}
          >
            {PAYMENT_STATUS_LABELS[row.original.status]}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
            Payments
          </h1>
          <p className="mt-1 text-body text-softGray">
            Every naira that came in, and how it was paid.
          </p>
        </div>
      </header>
      {paymentsQuery.isPending ? (
        <div aria-hidden="true" className="space-y-2">
          {Array.from({ length: 5 }, (_, index) => (
            <div
              className="h-16 animate-pulse rounded-2xl border border-border-soft bg-surface-subtle"
              key={index}
            />
          ))}
        </div>
      ) : paymentsQuery.isError ? (
        <p className="text-sm text-destructive" role="alert">
          Could not load payments. Refresh and try again.
        </p>
      ) : payments.length === 0 ? (
        <EmptyState
          description={
            hasFilters
              ? "Try a different reference, customer, status, or date range."
              : "Payments appear here when a customer pays an invoice or you record cash or a transfer."
          }
          icon={Wallet}
          title={hasFilters ? "No payments match" : "No payments yet"}
        />
      ) : (
        <>
          <StatStrip columns={3} label="Payment summary">
            <StatBlock
              hint={`${summary?.todayCount ?? 0} ${
                (summary?.todayCount ?? 0) === 1 ? "payment" : "payments"
              }`}
              icon={HandCoins}
              label="Payments today"
              tone="brand"
              value={formatKobo(summary?.todayKobo ?? 0)}
            />
            <StatBlock
              hint={`${summary?.pendingCount ?? 0} pending · ${summary?.failedCount ?? 0} failed`}
              icon={CalendarDays}
              label="This month"
              tone="warm"
              value={formatKobo(summary?.monthKobo ?? 0)}
            />
            <StatBlock
              hint={`${summary?.succeededCount ?? 0} successful payments`}
              icon={CircleCheck}
              label="Collected all time"
              tone="healthy"
              value={formatKobo(summary?.totalKobo ?? 0)}
            />
          </StatStrip>

          <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
            <div className="relative min-w-0 flex-1">
              <span className="sr-only">Search payments</span>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-softGray"
              />
              <Input
                aria-label="Search payments"
                className="h-11 rounded-full border-border-soft bg-card pl-10 pr-11"
                onChange={(event) => onSearchChange(event.currentTarget.value)}
                placeholder="Search by reference, invoice, or customer"
                type="search"
                value={searchInput}
              />
              {searchInput && (
                <button
                  aria-label="Clear search"
                  className="absolute right-0 top-0 grid size-11 place-items-center rounded-full text-softGray transition-colors hover:bg-surface-subtle hover:text-mainBlack focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
                  onClick={() => onSearchChange("")}
                  type="button"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
            </div>
            <LocationFilter
              isError={storesQuery.isError}
              isPending={storesQuery.isPending}
              onChange={(next) => setParams({ storeId: next || "all" })}
              stores={storesQuery.data?.body ?? []}
              value={effectiveStoreId}
            />
            <FormSelect
              className="h-11 w-full rounded-full border-border-soft bg-card py-5 lg:w-44"
              onValueChange={(value) =>
                setParams({
                  status: value === "all" || value === null ? undefined : value,
                })
              }
              options={STATUS_OPTIONS}
              placeholder="All statuses"
              value={status || "all"}
            />
            <FormSelect
              className="h-11 w-full rounded-full border-border-soft bg-card py-5 lg:w-44"
              onValueChange={(value) =>
                setParams({
                  method: value === "all" || value === null ? undefined : value,
                })
              }
              options={PROVIDER_OPTIONS}
              placeholder="All methods"
              value={provider || "all"}
            />
            <label className="flex items-center gap-2 text-sm text-softGray">
              <span className="sr-only">From date</span>
              <Input
                aria-label="From date"
                className="h-11 rounded-full border-border-soft bg-card"
                onChange={(event) =>
                  setParams({ from: event.currentTarget.value })
                }
                type="date"
                value={from}
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-softGray">
              <span className="sr-only">To date</span>
              <Input
                aria-label="To date"
                className="h-11 rounded-full border-border-soft bg-card"
                onChange={(event) =>
                  setParams({ to: event.currentTarget.value })
                }
                type="date"
                value={to}
              />
            </label>
            {hasFilters && (
              <button
                className="h-11 rounded-full px-4 text-sm font-medium text-mainGreen hover:bg-brand-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
                onClick={() => {
                  if (debounceRef.current) {
                    window.clearTimeout(debounceRef.current);
                  }
                  setSearchInput("");
                  setParams({
                    q: undefined,
                    status: undefined,
                    method: undefined,
                    storeId: undefined,
                    from: undefined,
                    to: undefined,
                  });
                }}
                type="button"
              >
                Clear filters
              </button>
            )}
          </div>
          <DataTable
            columns={columns}
            data={payments}
            getRowHref={(payment) =>
              `/dashboard/payments/${encodeURIComponent(payment._id)}`
            }
            getRowId={(payment) => payment._id}
            getRowLabel={(payment) =>
              `${payment.reference} for ${payment.invoice?.number ?? "invoice"}`
            }
            onPageChange={(nextPage) => setParams({ page: nextPage }, false)}
            onPageSizeChange={(nextSize) =>
              setParams({ size: nextSize, page: undefined })
            }
            page={page}
            pageSize={pageSize}
            renderMobileCard={(payment) => <PaymentCard payment={payment} />}
            totalRows={pagination?.total ?? 0}
          />
        </>
      )}
    </div>
  );
}
