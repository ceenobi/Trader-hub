import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { X } from "lucide-react";
import DataTable, { type DataTableColumn } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { FormSelect } from "@/components/ui/form-select";
import { Input } from "@/components/ui/input";
import { useAudit } from "@/features/audit/api";
import { getSessionQuery } from "@/middlewares/auth";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import type {
  AuditGroupId,
  AuditLogItem,
  TenantMembersResponse,
} from "@/types";

/**
 * What each group means to a trader. "platform" is Ownashop support touching
 * their account - shown, not hidden, because access should never be silent.
 */
const GROUP_LABELS: Record<AuditGroupId, string> = {
  auth: "Sign-in and security",
  access: "Team access",
  catalogue: "Products and customers",
  money: "Invoices and payments",
  settings: "Business settings",
  platform: "Ownashop support",
};

const GROUP_OPTIONS = [
  { name: "Everything", id: "all" },
  ...(Object.keys(GROUP_LABELS) as AuditGroupId[]).map((group) => ({
    name: GROUP_LABELS[group],
    id: group,
  })),
];

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  staff: "Staff",
  admin: "Ownashop admin",
  super_admin: "Ownashop admin",
  system: "System",
  anonymous: "Not signed in",
};

function ActorLine({ row }: { row: AuditLogItem }) {
  return (
    <span className="block truncate text-caption text-ink-500">
      {row.actor?.name ?? ROLE_LABELS[row.actorRole] ?? row.actorRole}
      {row.actor ? ` · ${ROLE_LABELS[row.actorRole] ?? row.actorRole}` : ""}
    </span>
  );
}

function AuditCard({ row }: { row: AuditLogItem }) {
  return (
    <div className="space-y-2 rounded-2xl border border-border-soft bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-body font-semibold text-mainBlack">
          {row.summary}
        </p>
        <span className="shrink-0 text-micro text-ink-500">
          {formatDate(row.createdAt)}
        </span>
      </div>
      <ActorLine row={row} />
      {row.ip && (
        <p className="text-micro text-ink-500">from {row.ip}</p>
      )}
    </div>
  );
}

export default function AuditLogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  // The API allows owners and managers only. Checking here too keeps a staff
  // member from landing on a page that can only answer 403.
  const sessionQuery = useQuery(getSessionQuery());
  const canRead =
    sessionQuery.data?.tenantRole === "owner" ||
    sessionQuery.data?.tenantRole === "manager";

  const group = (searchParams.get("group") ?? "") as AuditGroupId | "";
  const actorId = searchParams.get("actor") ?? "";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);
  const pageSize = 20;

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    // Any filter change starts from the first page.
    if (key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  // Keep the date range coherent: a start after the end clears the other side.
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

  const hasFilters = Boolean(group || actorId || from || to);
  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    ["group", "actor", "from", "to", "page"].forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
  };

  const auditQuery = useAudit({
    ...(group && { group }),
    ...(actorId && { actorId }),
    ...(from && { from }),
    // A date input is a day: include all of it.
    ...(to && { to: `${to}T23:59:59` }),
    page,
    limit: pageSize,
  }, canRead);
  const items = auditQuery.data?.body.items ?? [];
  const total = auditQuery.data?.body.total ?? 0;

  // Only used to fill the "who" filter; the page still works without it.
  const membersQuery = useQuery({
    queryKey: ["tenant-members"],
    queryFn: () => api.get<TenantMembersResponse["body"]>("/tenant/members"),
    enabled: canRead,
  });
  const memberOptions = [
    { name: "Anyone", id: "all" },
    ...(membersQuery.data?.body ?? []).map((member) => ({
      name: member.name,
      id: member._id,
    })),
  ];

  const columns = useMemo<DataTableColumn<AuditLogItem>[]>(
    () => [
      {
        id: "event",
        header: "Event",
        cell: ({ row }) => (
          <div className="flex min-w-48 max-w-md flex-col">
            <span className="text-body font-medium text-mainBlack">
              {row.original.summary}
            </span>
            <ActorLine row={row.original} />
          </div>
        ),
      },
      {
        id: "ip",
        header: "From",
        cell: ({ row }) => (
          <span className="text-caption tabular-nums text-ink-500">
            {row.original.ip ?? "—"}
          </span>
        ),
      },
      {
        id: "date",
        header: () => <span className="block text-right">When</span>,
        cell: ({ row }) => (
          <span className="block whitespace-nowrap text-right text-caption text-ink-500">
            {formatDate(row.original.createdAt)}
          </span>
        ),
      },
    ],
    [],
  );

  if (sessionQuery.isSuccess && !canRead) {
    return (
      <div className="rounded-2xl border border-border-soft bg-card p-6">
        <p className="text-body font-medium text-mainBlack">Activity log</p>
        <p className="mt-1 text-caption text-ink-500">
          Only the business owner or a manager can see the activity log.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section
        aria-label="Filters"
        className="grid grid-cols-2 gap-3 lg:flex lg:flex-wrap lg:items-start"
      >
        <div className="flex flex-col gap-1.5 lg:w-48">
          <label
            htmlFor="audit-group"
            className="text-caption font-medium text-ink-500"
          >
            Area
          </label>
          <FormSelect
            id="audit-group"
            className="w-full"
            options={GROUP_OPTIONS}
            value={group || "all"}
            onValueChange={(value) =>
              setParam("group", !value || value === "all" ? "" : value)
            }
          />
        </div>
        <div className="flex flex-col gap-1.5 lg:w-48">
          <label
            htmlFor="audit-actor"
            className="text-caption font-medium text-ink-500"
          >
            Team member
          </label>
          <FormSelect
            id="audit-actor"
            className="w-full"
            options={memberOptions}
            value={actorId || "all"}
            onValueChange={(value) =>
              setParam("actor", !value || value === "all" ? "" : value)
            }
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="audit-from"
            className="text-caption font-medium text-ink-500"
          >
            From
          </label>
          <Input
            id="audit-from"
            className="h-11 w-full lg:w-40"
            type="date"
            max={to || undefined}
            value={from}
            onChange={(event) => setDateParam("from", event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="audit-to"
            className="text-caption font-medium text-ink-500"
          >
            To
          </label>
          <Input
            id="audit-to"
            className="h-11 w-full lg:w-40"
            type="date"
            min={from || undefined}
            value={to}
            onChange={(event) => setDateParam("to", event.target.value)}
          />
        </div>
        {hasFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-11 justify-start gap-1.5 text-ink-500 lg:justify-center col-span-2 lg:col-auto"
            onClick={clearFilters}
          >
            <X aria-hidden="true" className="size-4" />
            Clear filters
          </Button>
        )}
      </section>

      {auditQuery.isError ? (
        <div className="rounded-2xl border border-border-soft bg-card p-6 text-body text-ink-500">
          <p className="font-medium text-mainBlack">
            Activity could not be loaded.
          </p>
          <p className="mt-1">
            {auditQuery.error instanceof Error
              ? auditQuery.error.message
              : "Check your connection and try again."}
          </p>
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={items}
          emptyMessage={
            auditQuery.isPending
              ? "Loading activity…"
              : "No activity in this range."
          }
          getRowId={(row) => row.id}
          page={page}
          pageSize={pageSize}
          totalRows={total}
          onPageChange={(next) => setParam("page", String(next))}
          onPageSizeChange={() => undefined}
          renderMobileCard={(row) => <AuditCard row={row} />}
        />
      )}

      <p className="text-caption text-ink-500">
        Activity is kept for 12 months. Ownashop support reads are recorded
        here too.
      </p>
    </div>
  );
}
