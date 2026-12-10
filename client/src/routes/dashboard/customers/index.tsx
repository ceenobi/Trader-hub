import { useEffect, useMemo, useState } from "react";
import { Coins, Plus, Search, Users } from "lucide-react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import DataTable, {
  type DataTableColumn,
} from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCustomers } from "@/features/customers/api";
import type { CustomerListParams } from "@/features/customers/api";
import { formatKobo } from "@/lib/utils";
import type { CustomerSummary } from "@/types";

const PROFILE_LABELS: Record<CustomerSummary["priceProfile"], string> = {
  retail: "Retail",
  semiWholesale: "Semi-wholesale",
  bulkImporter: "Bulk importer",
};

const PROFILE_BARS = [
  { key: "retail", label: "Retail", color: "bg-mainGreen" },
  { key: "semiWholesale", label: "Semi-wholesale", color: "bg-warm-ink" },
  { key: "bulkImporter", label: "Bulk importer", color: "bg-brand-forest" },
] as const;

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
    <div className="flex h-full w-full flex-col items-stretch justify-start rounded-2xl border border-border-soft bg-white p-4 text-left">
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate text-base font-semibold text-mainBlack">
            {customer.name}
          </span>
          <span className="mt-0.5 block truncate text-xs text-softGray">
            {customer.phone}
            {customer.email ? ` · ${customer.email}` : ""}
          </span>
        </span>
        <span className="shrink-0 rounded-full bg-brand-soft px-2.5 py-1 text-xs font-medium text-status-healthy">
          {PROFILE_LABELS[customer.priceProfile]}
        </span>
      </span>
      <span className="mt-4 flex items-end justify-between gap-3 border-t border-border-soft pt-3">
        <span>
          <span
            className={`block text-base font-semibold ${
              customer.balanceKobo > 0 ? "text-status-low" : "text-mainBlack"
            }`}
          >
            {formatKobo(customer.balanceKobo)}
          </span>
          <span className="text-[0.7rem] text-softGray">owed</span>
        </span>
        <span className="text-right text-xs text-softGray">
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
      className="overflow-hidden rounded-3xl border border-border-soft bg-white"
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
          <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-medium text-status-healthy">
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
    <div className="container mx-auto space-y-8 px-4 pb-8">
      <header className="hidden lg:flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-softGray">Clients</p>
          <h1 className="text-xl font-semibold text-mainBlack lg:text-2xl">
            Customers
          </h1>
        </div>
        <ButtonLink
          className="h-11 w-full rounded-full bg-mainGreen px-4 text-white hover:bg-mainGreen/90 sm:w-auto"
          to="/dashboard/customers/add"
        >
          <Plus aria-hidden="true" />
          Add customer
        </ButtonLink>
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        <Card className="border-0 bg-brand-forest text-white" size="sm">
          <CardHeader>
            <CardTitle className="text-xs font-medium text-white/70">
              Owed to you
            </CardTitle>
            <CardAction>
              <span className="grid size-8 place-items-center rounded-full bg-white/15 text-white">
                <Coins aria-hidden="true" className="size-4" />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-status-low-bg">
              {formatKobo(summary?.totalOwedKobo ?? 0)}
            </p>
            <p className="mt-1 text-xs text-white/70">
              {summary?.openInvoices ?? 0} open invoice
              {(summary?.openInvoices ?? 0) === 1 ? "" : "s"}
            </p>
          </CardContent>
        </Card>
        <Card className="border-0 bg-surface-warm" size="sm">
          <CardHeader>
            <CardTitle className="text-xs font-medium text-softGray">
              Customers
            </CardTitle>
            <CardAction>
              <span className="grid size-8 place-items-center rounded-full bg-white text-mainGreen">
                <Users aria-hidden="true" className="size-4" />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-mainBlack">
              {(summary?.totalCustomers ?? customers.length).toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-softGray">on your books</p>
          </CardContent>
        </Card>

        <Card className="border-0 bg-brand-soft" size="sm">
          <CardHeader>
            <CardTitle className="text-xs font-medium text-warm-ink/70">
              Customer mix
            </CardTitle>
            <CardAction>
              <span className="grid size-8 place-items-center rounded-full bg-white/70 text-warm-ink">
                <Users aria-hidden="true" className="size-4" />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {PROFILE_BARS.map((bar) => {
              const count = summary?.profileCounts?.[bar.key] ?? 0;
              return (
                <div key={bar.key}>
                  <div className="flex items-center justify-between gap-2 text-xs text-warm-ink">
                    <span className="truncate">{bar.label}</span>
                    <span className="font-semibold tabular-nums">{count}</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/70">
                    <div
                      className={`h-full rounded-full ${bar.color}`}
                      style={{ width: `${(count / maxProfile) * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative block min-w-0 flex-1">
          <span className="sr-only">Search customers</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-softGray"
          />
          <Input
            aria-label="Search customers"
            className="h-11 rounded-xl border-border-soft bg-white pl-9"
            onChange={(event) => setSearchInput(event.currentTarget.value)}
            placeholder="Search by name, phone, or email"
            type="search"
            value={searchInput}
          />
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
        <section className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-softGray/40 bg-surface-subtle px-5 py-20 text-center">
          <img src="/no-client.svg" alt="No customers" />
          <h2 className="mt-5 text-lg font-semibold text-mainBlack">
            {search || balanceFilter !== "all" || profileFilter !== "all"
              ? "No customers match"
              : "No customers yet"}
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-softGray">
            Add a customer with just a name and phone number, then send them a
            bill on WhatsApp.
          </p>
          <ButtonLink
            className="mt-6 h-11 rounded-full bg-mainGreen px-5 text-white hover:bg-mainGreen/90"
            to="/dashboard/customers/add"
          >
            <Plus aria-hidden="true" />
            Add customer
          </ButtonLink>
        </section>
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
