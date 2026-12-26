import { useState } from "react";
import { useSearchParams } from "react-router";
import { Building2, Search, SearchX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import DataTable, { type DataTableColumn } from "@/components/ui/data-table";
import EmptyState from "@/components/ui/empty-state";
import { FormSelect } from "@/components/ui/form-select";
import { Input } from "@/components/ui/input";
import {
  AdminBusinessCard,
  AdminErrorState,
  AdminPageHeader,
  AdminRefreshButton,
  AdminTableSkeleton,
  BusinessStandingBadge,
  FilterField,
  SubscriptionStatusBadge,
} from "@/features/admin/components";
import { useAdminBusinesses, useAdminQueryGuard } from "@/features/admin/api";
import {
  ADMIN_SUBSCRIPTION_STATUSES,
  BUSINESS_STANDINGS,
  BUSINESS_STANDING_LABELS,
  DEFAULT_ADMIN_LIMIT,
  PLAN_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  parseBusinessFilters,
  type AdminBusinessFilters,
} from "@/lib/admin";
import { formatDate } from "@/lib/utils";
import type { AdminBusinessListItem } from "@/types";

const STANDING_OPTIONS = [
  { name: "All standings", id: "all" },
  ...BUSINESS_STANDINGS.map((status) => ({
    name: BUSINESS_STANDING_LABELS[status],
    id: status,
  })),
];

const SUBSCRIPTION_OPTIONS = [
  { name: "Any subscription", id: "all" },
  ...ADMIN_SUBSCRIPTION_STATUSES.map((status) => ({
    name: SUBSCRIPTION_STATUS_LABELS[status],
    id: status,
  })),
];

const COLUMNS: DataTableColumn<AdminBusinessListItem>[] = [
  {
    id: "business",
    header: "Business",
    cell: ({ row }) => (
      <div className="flex min-w-44 max-w-72 flex-col">
        <span className="truncate text-body font-semibold text-foreground">
          {row.original.name}
        </span>
        <span className="text-caption text-muted-foreground">
          Joined {formatDate(row.original.createdAt)}
        </span>
      </div>
    ),
  },
  {
    id: "standing",
    header: "Standing",
    cell: ({ row }) => <BusinessStandingBadge status={row.original.status} />,
  },
  {
    id: "owner",
    header: "Owner",
    cell: ({ row }) => {
      const owner = row.original.owner;
      if (!owner) {
        return (
          <span className="text-caption text-muted-foreground">
            No owner on file
          </span>
        );
      }
      return (
        <div className="flex min-w-44 max-w-64 flex-col">
          <span className="truncate text-body font-medium text-foreground">
            {owner.name}
          </span>
          <span className="truncate text-caption text-muted-foreground">
            {owner.email}
          </span>
          <span className="text-caption text-muted-foreground">
            {owner.phone || "No phone"}
          </span>
        </div>
      );
    },
  },
  {
    id: "subscription",
    header: "Subscription",
    cell: ({ row }) => {
      const subscription = row.original.subscription;
      return (
        <div className="flex flex-col items-start gap-1">
          <SubscriptionStatusBadge status={subscription.status} />
          {subscription.status && (
            <span className="text-caption text-muted-foreground">
              {subscription.planId
                ? PLAN_LABELS[subscription.planId]
                : "No plan"}
              {subscription.currentPeriodEnd
                ? ` · until ${formatDate(subscription.currentPeriodEnd)}`
                : ""}
            </span>
          )}
        </div>
      );
    },
  },
  {
    id: "footprint",
    header: "Footprint",
    cell: ({ row }) => (
      <div className="flex flex-col text-caption text-muted-foreground">
        <span className="tabular-nums">
          {row.original.counts.stores}{" "}
          {row.original.counts.stores === 1 ? "store" : "stores"}
        </span>
        <span className="tabular-nums">
          {row.original.counts.members}{" "}
          {row.original.counts.members === 1 ? "team member" : "team members"}
        </span>
      </div>
    ),
  },
];

function SearchForm({
  initial,
  onSearch,
}: {
  initial: string;
  onSearch: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      className="flex w-full items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(value.trim());
      }}
      role="search"
    >
      <div className="min-w-0 flex-1">
        <FilterField id="business-search" label="Search businesses or owners">
          <Input
            className="h-11 bg-card"
            id="business-search"
            onChange={(event) => setValue(event.currentTarget.value)}
            placeholder="Business name, owner name, email or phone"
            type="search"
            value={value}
          />
        </FilterField>
      </div>
      <Button className="h-11 shrink-0 rounded-xl" type="submit">
        <Search aria-hidden="true" />
        Search
      </Button>
    </form>
  );
}

export default function AdminBusinessesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters: AdminBusinessFilters = parseBusinessFilters(searchParams);
  const businessQuery = useAdminBusinesses(filters);
  useAdminQueryGuard(businessQuery.error);

  const data = businessQuery.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;

  const setParam = (key: string, value: string, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (resetPage && key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const setLimit = (limit: number) => {
    const next = new URLSearchParams(searchParams);
    if (limit === DEFAULT_ADMIN_LIMIT) next.delete("limit");
    else next.set("limit", String(limit));
    next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const setPage = (page: number) => {
    const next = new URLSearchParams(searchParams);
    if (page <= 1) next.delete("page");
    else next.set("page", String(page));
    setSearchParams(next, { replace: true });
  };

  const hasFilters = Boolean(
    filters.search || filters.status || filters.subscriptionStatus,
  );

  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    ["search", "status", "subscriptionStatus", "page"].forEach((key) =>
      next.delete(key),
    );
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        actions={
          <AdminRefreshButton
            loading={businessQuery.isFetching}
            onClick={() => void businessQuery.refetch()}
          />
        }
        description={
          data
            ? `${total} ${total === 1 ? "business" : "businesses"} match the current view.`
            : "Search businesses and owners, then inspect a business standing, team and subscription."
        }
        title="Businesses"
      />

      <section
        aria-label="Business filters"
        className="rounded-2xl border border-border-soft bg-card p-4 shadow-card sm:p-5"
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
          <SearchForm
            initial={filters.search ?? ""}
            key={filters.search ?? ""}
            onSearch={(value) => setParam("search", value)}
          />
          <div className="grid grid-cols-2 gap-3 lg:contents">
            <FilterField id="business-status" label="Standing">
              <FormSelect
                id="business-status"
                options={STANDING_OPTIONS}
                value={filters.status ?? "all"}
                onValueChange={(value) =>
                  setParam(
                    "status",
                    !value || value === "all" ? "" : value,
                  )
                }
              />
            </FilterField>
            <FilterField id="business-subscription" label="Subscription">
              <FormSelect
                id="business-subscription"
                options={SUBSCRIPTION_OPTIONS}
                value={filters.subscriptionStatus ?? "all"}
                onValueChange={(value) =>
                  setParam(
                    "subscriptionStatus",
                    !value || value === "all" ? "" : value,
                  )
                }
              />
            </FilterField>
          </div>
          {hasFilters && (
            <Button
              className="h-11 justify-center rounded-xl"
              onClick={clearFilters}
              type="button"
              variant="ghost"
            >
              <X aria-hidden="true" />
              Clear
            </Button>
          )}
        </div>
      </section>

      {businessQuery.isPending ? (
        <AdminTableSkeleton label="Loading businesses" rows={6} />
      ) : businessQuery.isError ? (
        <AdminErrorState
          message={
            businessQuery.error instanceof Error
              ? businessQuery.error.message
              : "The business directory could not be loaded."
          }
          onRetry={() => void businessQuery.refetch()}
          title="Could not load businesses"
        />
      ) : items.length === 0 ? (
        <EmptyState
          action={
            hasFilters ? (
              <Button
                className="h-11 rounded-full"
                onClick={clearFilters}
                type="button"
                variant="outline"
              >
                Clear filters
              </Button>
            ) : undefined
          }
          description={
            hasFilters
              ? "Try a different name, owner contact, standing or subscription status."
              : "Businesses will appear here as traders create their accounts."
          }
          icon={hasFilters ? SearchX : Building2}
          title={
            hasFilters
              ? "No businesses match these filters"
              : "No businesses yet"
          }
        />
      ) : (
        <DataTable
          columns={COLUMNS}
          data={items}
          getRowHref={(item) => `/admin/businesses/${item.id}`}
          getRowId={(item) => item.id}
          getRowLabel={(item) => item.name}
          onPageChange={setPage}
          onPageSizeChange={setLimit}
          page={filters.page}
          pageSize={filters.limit}
          renderMobileCard={(item) => <AdminBusinessCard item={item} />}
          totalRows={total}
        />
      )}
    </div>
  );
}
