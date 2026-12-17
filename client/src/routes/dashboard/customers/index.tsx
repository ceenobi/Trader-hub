import { useEffect, useMemo, useState } from "react";
import { HandCoins, Plus, Search, Users, X } from "lucide-react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import DataTable, {
  type DataTableColumn,
} from "@/components/ui/data-table";
import EmptyState from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import StatBlock from "@/components/ui/stat-block";
import StatStrip from "@/components/ui/stat-strip";
import { useCustomers, useReceivablesAging } from "@/features/customers/api";
import type { CustomerListParams } from "@/features/customers/api";
import { formatKobo } from "@/lib/utils";
import type { CustomerSummary } from "@/types";

const PROFILE_LABELS: Record<CustomerSummary["priceProfile"], string> = {
  retail: "Retail",
  semiWholesale: "Semi-wholesale",
  bulkImporter: "Bulk importer",
};

const PROFILE_BARS = [
  { key: "retail", label: "Retail", color: "bg-primary" },
  { key: "semiWholesale", label: "Semi-wholesale", color: "bg-warm-ink" },
  { key: "bulkImporter", label: "Bulk importer", color: "bg-lime" },
] as const;

const PROFILE_BADGE_CLASSES =
  "inline-flex shrink-0 rounded-full bg-surface-subtle px-2.5 py-1 text-micro font-medium text-softGray";

const FILTER_OPTIONS = [
  { value: "all", label: "All" },
  { value: "owing", label: "Owing" },
  { value: "settled", label: "Settled" },
] as const;

const PROFILE_FILTERS = [
  { value: "retail", label: "Retail" },
  { value: "semiWholesale", label: "Wholesale" },
  { value: "bulkImporter", label: "Bulk" },
] as const;

function CustomerCard({ customer }: { customer: CustomerSummary }) {
  return (
    <div className="flex h-full w-full flex-col items-stretch justify-start rounded-2xl border border-border-soft bg-card p-4 text-left">
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate text-body-lg font-semibold text-mainBlack">
            {customer.name}
          </span>
          <span className="mt-0.5 block truncate text-caption text-ink-500">
            {customer.phone}
            {customer.email ? ` · ${customer.email}` : ""}
          </span>
        </span>
        <span className={`${PROFILE_BADGE_CLASSES}`}>
          {PROFILE_LABELS[customer.priceProfile]}
        </span>
      </span>
      <span className="mt-4 flex items-end justify-between gap-3 border-t border-border-soft pt-3">
        <span>
          <span
            className={`block text-body-lg font-semibold tabular-nums ${
              customer.balanceKobo > 0 ? "text-status-low" : "text-mainBlack"
            }`}
          >
            {formatKobo(customer.balanceKobo)}
          </span>
          <span className="text-micro text-ink-500">owed</span>
        </span>
        <span className="text-right text-caption text-ink-500">
          {customer.openInvoices} open{" "}
          {customer.openInvoices === 1 ? "invoice" : "invoices"}
        </span>
      </span>
    </div>
  );
}

function CustomerListSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden rounded-2xl border border-border-soft bg-card"
    >
      {/* Table on wider screens, matching DataTable's md breakpoint */}
      <div className="hidden md:block">
        <div className="flex h-12 items-center gap-6 border-b border-border-soft bg-surface-subtle px-4">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-3 w-16" />
          <Skeleton className="ml-auto h-3 w-14" />
          <Skeleton className="h-3 w-14" />
        </div>
        {Array.from({ length: 6 }, (_, index) => (
          <div
            className="flex h-16 items-center gap-6 border-b border-border-soft px-4 last:border-b-0"
            key={index}
          >
            <div className="flex min-w-40 items-center gap-3">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <div className="space-y-2">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-2.5 w-24" />
              </div>
            </div>
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-6 w-20 rounded-full" />
            <Skeleton className="ml-auto h-3 w-20" />
            <Skeleton className="h-3 w-10" />
          </div>
        ))}
      </div>

      {/* Cards on phones */}
      <div className="space-y-3 p-3 md:hidden">
        {Array.from({ length: 3 }, (_, index) => (
          <div
            className="space-y-4 rounded-2xl border border-border-soft p-4"
            key={index}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-40 max-w-full" />
              </div>
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
            <div className="flex items-end justify-between border-t border-border-soft pt-3">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
        ))}
      </div>

      <div className="flex h-14 items-center justify-between border-t border-border-soft px-4">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-8 w-32 rounded-full" />
      </div>
    </div>
  );
}

export default function Customers() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const balanceFilter = searchParams.get("filter") ?? "all";
  const profileFilter = searchParams.get("profile") ?? "all";

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timeoutId);
  }, [searchInput]);

  const customersQuery = useCustomers({
    search,
    // "all" is a UI sentinel, not a stored profile; sending it fails the
    // server's enum validation.
    profile:
      profileFilter === "all"
        ? undefined
        : (profileFilter as CustomerListParams["profile"]),
    balance: balanceFilter as CustomerListParams["balance"],
    page,
    limit: pageSize,
  });
  const customers = customersQuery.data?.body.items ?? [];
  const summary = customersQuery.data?.body.summary;
  const pagination = customersQuery.data?.body.pagination;
  const agingQuery = useReceivablesAging();
  const aging = agingQuery.data?.body;
  const profileCounts = summary?.profileCounts;
  const maxProfile = Math.max(
    1,
    ...PROFILE_BARS.map((bar) => profileCounts?.[bar.key] ?? 0),
  );

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
    setPage(1);
  };

  const hasFilters = Boolean(
    search || balanceFilter !== "all" || profileFilter !== "all",
  );

  const clearFilters = () => {
    setSearchInput("");
    setSearch("");
    setPage(1);
    const next = new URLSearchParams(searchParams);
    next.delete("filter");
    next.delete("profile");
    setSearchParams(next, { replace: true });
  };

  const columns = useMemo<DataTableColumn<CustomerSummary>[]>(
    () => [
      {
        id: "customer",
        header: "Customer",
        cell: ({ row }) => (
          <div className="flex min-w-40 flex-col">
            <span className="truncate font-semibold text-mainBlack">
              {row.original.name}
            </span>
            <span className="truncate text-xs text-softGray">
              {row.original.email ?? "No email"}
            </span>
          </div>
        ),
      },
      {
        id: "phone",
        header: "Phone",
        cell: ({ row }) => (
          <span className="text-sm text-mainBlack">{row.original.phone}</span>
        ),
      },
      {
        id: "profile",
        header: "Profile",
        cell: ({ row }) => (
          <span className={`${PROFILE_BADGE_CLASSES}`}>
            {PROFILE_LABELS[row.original.priceProfile]}
          </span>
        ),
      },
      {
        id: "balance",
        header: () => <span className="block text-right">Owed</span>,
        cell: ({ row }) => (
          <span
            className={`block text-right font-semibold tabular-nums ${
              row.original.balanceKobo > 0
                ? "text-status-low"
                : "text-mainBlack"
            }`}
          >
            {formatKobo(row.original.balanceKobo)}
          </span>
        ),
      },
      {
        id: "openInvoices",
        header: () => <span className="block text-right">Open bills</span>,
        cell: ({ row }) => (
          <span className="block text-right text-sm tabular-nums text-mainBlack">
            {row.original.openInvoices}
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
            Customers
          </h1>
          <p className="mt-1 text-body text-softGray">
            Who buys from you, and who still owes you.
          </p>
        </div>
        <ButtonLink
          className="h-11 w-full rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90 sm:w-auto"
          to="/dashboard/customers/add"
        >
          <Plus aria-hidden="true" />
          Add customer
        </ButtonLink>
      </header>

      {aging && aging.totals.totalKobo > 0 && (
        <section
          aria-labelledby="receivables-aging-title"
          className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              className="font-heading text-lg font-bold tracking-tight text-mainBlack"
              id="receivables-aging-title"
            >
              Who owes you, and how old
            </h2>
            <p className="text-caption font-medium text-softGray">
              {aging.totals.customersOwing}{" "}
              {aging.totals.customersOwing === 1 ? "customer" : "customers"} ·{" "}
              {formatKobo(aging.totals.totalKobo)} outstanding
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { key: "currentKobo", label: "Not due yet", tone: "bg-surface-subtle text-mainBlack" },
              { key: "days1to30Kobo", label: "1–30 days", tone: "bg-amberLight text-warm-ink" },
              { key: "days31to60Kobo", label: "31–60 days", tone: "bg-status-low-bg text-status-low" },
              { key: "days61PlusKobo", label: "60+ days", tone: "bg-status-out-bg text-status-out" },
            ].map((bucket) => (
              <div
                className={`rounded-xl p-3 ${bucket.tone}`}
                key={bucket.key}
              >
                <p className="text-micro font-medium">{bucket.label}</p>
                <p className="mt-1 font-heading text-title font-bold tabular-nums">
                  {formatKobo(
                    aging.totals[
                      bucket.key as keyof typeof aging.totals
                    ] as number,
                  )}
                </p>
              </div>
            ))}
          </div>
          {aging.customers.some(
            (customer) =>
              customer.days31to60Kobo > 0 || customer.days61PlusKobo > 0,
          ) && (
            <ul className="divide-y divide-border-soft text-sm">
              {aging.customers
                .filter(
                  (customer) =>
                    customer.days31to60Kobo > 0 || customer.days61PlusKobo > 0,
                )
                .slice(0, 5)
                .map((customer) => (
                  <li
                    className="flex items-center justify-between gap-3 py-2"
                    key={customer.customerId}
                  >
                    <span className="min-w-0 truncate text-mainBlack">
                      {customer.name}
                    </span>
                    <span className="shrink-0 text-xs text-status-low">
                      {formatKobo(
                        customer.days31to60Kobo + customer.days61PlusKobo,
                      )}{" "}
                      overdue 31+ days
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </section>
      )}

      <StatStrip columns={3} label="Customer summary">
        <StatBlock
          hint={`${summary?.openInvoices ?? 0} open ${
            (summary?.openInvoices ?? 0) === 1 ? "invoice" : "invoices"
          }`}
          icon={HandCoins}
          label="Owed to you"
          tone="warm"
          value={formatKobo(summary?.totalOwedKobo ?? 0)}
        />
        <StatBlock
          hint="on your books"
          icon={Users}
          label="Customers"
          tone="brand"
          value={(summary?.totalCustomers ?? customers.length).toLocaleString()}
        />
        <section
          aria-label="Customer mix"
          className="rounded-2xl border border-border-soft bg-card p-5 shadow-card"
        >
          <p className="text-caption font-medium text-softGray">Customer mix</p>
          <div className="mt-3 space-y-2.5">
            {PROFILE_BARS.map((bar) => {
              const count = summary?.profileCounts?.[bar.key] ?? 0;
              return (
                <div key={bar.key}>
                  <div className="flex items-center justify-between gap-2 text-micro text-softGray">
                    <span className="truncate">{bar.label}</span>
                    <span className="font-semibold tabular-nums text-mainBlack">
                      {count}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className={`h-full rounded-full ${bar.color}`}
                      style={{ width: `${(count / maxProfile) * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </StatStrip>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <span className="sr-only">Search customers</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-softGray"
          />
          <Input
            aria-label="Search customers"
            className="h-11 rounded-full border-border-soft bg-card pl-10 pr-11"
            onChange={(event) => setSearchInput(event.currentTarget.value)}
            placeholder="Search by name, phone, or email"
            type="search"
            value={searchInput}
          />
          {searchInput && (
            <button
              aria-label="Clear search"
              className="absolute right-0 top-0 grid size-11 place-items-center rounded-full text-softGray transition-colors hover:bg-surface-subtle hover:text-mainBlack focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
              onClick={() => setSearchInput("")}
              type="button"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter customers">
          {FILTER_OPTIONS.map((option) => (
            <Button
              aria-pressed={balanceFilter === option.value}
              className="h-11 rounded-full px-4"
              key={option.value}
              onClick={() => setParam("filter", option.value)}
              type="button"
              variant={balanceFilter === option.value ? "default" : "outline"}
            >
              {option.label}
            </Button>
          ))}
          <span aria-hidden="true" className="mx-1 hidden w-px self-stretch bg-border-soft sm:block" />
          {PROFILE_FILTERS.map((option) => (
            <Button
              aria-pressed={profileFilter === option.value}
              className="h-11 rounded-full px-4"
              key={option.value}
              onClick={() =>
                setParam("profile", profileFilter === option.value ? "all" : option.value)
              }
              type="button"
              variant={profileFilter === option.value ? "default" : "outline"}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>

      {customersQuery.isPending ? (
        <CustomerListSkeleton />
      ) : customersQuery.isError ? (
        <p className="text-sm text-destructive" role="alert">
          Could not load your customers. Refresh and try again.
        </p>
      ) : customers.length === 0 ? (
        <EmptyState
          action={
            hasFilters ? (
              <Button
                className="h-11 rounded-full px-5"
                onClick={clearFilters}
                type="button"
                variant="outline"
              >
                Clear filters
              </Button>
            ) : (
              <ButtonLink
                className="h-11 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
                to="/dashboard/customers/add"
              >
                <Plus aria-hidden="true" />
                Add customer
              </ButtonLink>
            )
          }
          description={
            hasFilters
              ? "Try a different name, phone, or filter."
              : "Add a customer with just a name and phone number, then send them a bill on WhatsApp."
          }
          icon={Users}
          title={hasFilters ? "No customers match" : "No customers yet"}
        />
      ) : (
        <DataTable
          columns={columns}
          data={customers}
          getRowHref={(customer) =>
            `/dashboard/customers/${encodeURIComponent(customer._id)}`
          }
          getRowId={(customer) => customer._id}
          getRowLabel={(customer) => customer.name}
          onPageChange={setPage}
          onPageSizeChange={(nextPageSize) => {
            setPageSize(nextPageSize);
            setPage(1);
          }}
          page={page}
          pageSize={pageSize}
          renderMobileCard={(customer) => (
            <CustomerCard customer={customer} />
          )}
          totalRows={pagination?.total ?? 0}
        />
      )}
    </div>
  );
}
