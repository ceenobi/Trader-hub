import { useSearchParams } from "react-router";
import { ScrollText, X } from "lucide-react";
import DataTable, { type DataTableColumn } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import EmptyState from "@/components/ui/empty-state";
import { FormSelect } from "@/components/ui/form-select";
import { Input } from "@/components/ui/input";
import {
  AdminActorLine,
  AdminErrorState,
  AdminPageHeader,
  AdminPageSkeleton,
  AdminRefreshButton,
  AdminTenantSummary,
  FilterField,
} from "@/features/admin/components";
import { useAdminAudit, useAdminQueryGuard } from "@/features/admin/api";
import {
  AUDIT_GROUPS,
  AUDIT_GROUP_LABELS,
  DEFAULT_ADMIN_LIMIT,
  parseAuditFilters,
  type AdminAuditFilters,
} from "@/lib/admin";
import { formatDateTime } from "@/lib/utils";
import type { AdminAuditItem } from "@/types";

const GROUP_OPTIONS = [
  { name: "All areas", id: "all" },
  ...AUDIT_GROUPS.map((group) => ({
    name: AUDIT_GROUP_LABELS[group],
    id: group,
  })),
];

const COLUMNS: DataTableColumn<AdminAuditItem>[] = [
  {
    id: "event",
    header: "Event",
    cell: ({ row }) => (
      <div className="flex min-w-56 max-w-md flex-col">
        <span className="text-body font-medium text-foreground">
          {row.original.summary}
        </span>
        <span className="truncate font-mono text-micro text-muted-foreground">
          {row.original.action}
        </span>
      </div>
    ),
  },
  {
    id: "actor",
    header: "Actor",
    cell: ({ row }) => <AdminActorLine item={row.original} />,
  },
  {
    id: "business",
    header: "Business",
    cell: ({ row }) => (
      <AdminTenantSummary fallback="Platform" tenant={row.original.tenant} />
    ),
  },
  {
    id: "when",
    header: () => <span className="block text-right">When</span>,
    cell: ({ row }) => (
      <span className="block whitespace-nowrap text-right text-caption text-muted-foreground">
        {formatDateTime(row.original.createdAt)}
      </span>
    ),
  },
];

function AuditCard({ item }: { item: AdminAuditItem }) {
  return (
    <div className="space-y-2 rounded-2xl border border-border-soft bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-body font-semibold text-foreground">
          {item.summary}
        </p>
        <span className="shrink-0 text-micro text-muted-foreground">
          {formatDateTime(item.createdAt)}
        </span>
      </div>
      <AdminActorLine item={item} />
      <div className="flex items-center justify-between gap-2">
        <AdminTenantSummary fallback="Platform" tenant={item.tenant} />
        <span className="truncate font-mono text-micro text-muted-foreground">
          {item.action}
        </span>
      </div>
    </div>
  );
}

export default function AdminAuditPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters: AdminAuditFilters = parseAuditFilters(searchParams);
  const tenantId = filters.tenantId;
  const auditQuery = useAdminAudit(filters);
  useAdminQueryGuard(auditQuery.error);

  const data = auditQuery.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const tenantName = items.find((item) => item.tenant)?.tenant?.name ?? null;

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const setDateParam = (key: "from" | "to", value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    const nextFrom = next.get("from");
    const nextTo = next.get("to");
    if (nextFrom && nextTo && nextFrom > nextTo) {
      next.delete(key === "from" ? "to" : "from");
    }
    next.delete("page");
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

  const hasFilters = Boolean(filters.group || filters.from || filters.to);
  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    ["group", "from", "to", "page"].forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
  };

  const header = (
    <AdminPageHeader
      actions={
        <>
          {tenantId && (
            <ButtonLink className="h-11 rounded-full" to="/admin/audit" variant="outline">
              Platform-wide view
            </ButtonLink>
          )}
          <AdminRefreshButton
            loading={auditQuery.isFetching}
            onClick={() => void auditQuery.refetch()}
          />
        </>
      }
      description={
        tenantId
          ? "Scoped to one business. Reading this trail records an admin audit row."
          : "Platform-wide trader and Ownshop staff activity. Reading this trail records an admin audit row."
      }
      title="Audit"
    />
  );

  if (auditQuery.isPending) {
    return (
      <div className="space-y-6">
        {header}
        <AdminPageSkeleton />
      </div>
    );
  }

  if (auditQuery.isError && !data) {
    return (
      <div className="space-y-6">
        {header}
        <AdminErrorState
          message={
            auditQuery.error instanceof Error
              ? auditQuery.error.message
              : "The audit trail could not be loaded."
          }
          onRetry={() => void auditQuery.refetch()}
          title="Could not load audit trail"
        />
        {tenantId && (
          <div>
            <ButtonLink className="h-11 rounded-full" to="/admin/audit" variant="outline">
              View platform-wide audit
            </ButtonLink>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}

      {tenantId && (
        <section
          aria-label="Business scope"
          className="flex flex-col gap-3 rounded-2xl border border-border-soft bg-card p-4 shadow-card sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-caption font-medium text-muted-foreground">
              Business scope
            </p>
            <p className="truncate text-body font-semibold text-foreground">
              {tenantName ?? `Business ${tenantId}`}
            </p>
          </div>
          <ButtonLink
            className="h-11 shrink-0 rounded-full"
            to={`/admin/businesses/${encodeURIComponent(tenantId)}`}
            variant="outline"
          >
            Open business
          </ButtonLink>
        </section>
      )}

      <section
        aria-label="Audit filters"
        className="rounded-2xl border border-border-soft bg-card p-4 shadow-card sm:p-5"
      >
        <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
          <FilterField
            className="col-span-2 sm:w-60"
            id="admin-audit-group"
            label="Area"
          >
            <FormSelect
              id="admin-audit-group"
              options={GROUP_OPTIONS}
              value={filters.group ?? "all"}
              onValueChange={(value) =>
                setParam("group", !value || value === "all" ? "" : value)
              }
            />
          </FilterField>
          <FilterField id="admin-audit-from" label="From">
            <Input
              className="h-11 sm:w-40"
              id="admin-audit-from"
              max={filters.to || undefined}
              onChange={(event) => setDateParam("from", event.target.value)}
              type="date"
              value={filters.from ?? ""}
            />
          </FilterField>
          <FilterField id="admin-audit-to" label="To">
            <Input
              className="h-11 sm:w-40"
              id="admin-audit-to"
              min={filters.from || undefined}
              onChange={(event) => setDateParam("to", event.target.value)}
              type="date"
              value={filters.to ?? ""}
            />
          </FilterField>
          {hasFilters && (
            <Button
              className="col-span-2 h-11 rounded-xl sm:col-auto"
              onClick={clearFilters}
              type="button"
              variant="ghost"
            >
              <X aria-hidden="true" />
              Clear filters
            </Button>
          )}
        </div>
      </section>

      {items.length === 0 ? (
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
            ) : tenantId ? (
              <ButtonLink className="h-11 rounded-full" to="/admin/audit" variant="outline">
                View platform-wide audit
              </ButtonLink>
            ) : undefined
          }
          description={
            tenantId
              ? "This business has no recorded activity for the chosen filters and date range."
              : "No trader or staff activity matches these filters yet."
          }
          icon={ScrollText}
          title="No activity found"
        />
      ) : (
        <DataTable
          columns={COLUMNS}
          data={items}
          getRowId={(item) => item.id}
          onPageChange={setPage}
          onPageSizeChange={setLimit}
          page={filters.page}
          pageSize={filters.limit}
          renderMobileCard={(item) => <AuditCard item={item} />}
          totalRows={total}
        />
      )}

      <p className="text-caption text-muted-foreground">
        Showing {items.length} of {total} matching{" "}
        {total === 1 ? "entry" : "entries"}. Activity is kept for 12 months.
      </p>
    </div>
  );
}
