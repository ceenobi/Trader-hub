import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import DataTable, { type DataTableColumn } from "@/components/ui/data-table";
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
      <section aria-label="Filters" className="flex flex-col gap-3 sm:flex-row">
        <div className="sm:w-48">
          <label className="sr-only" htmlFor="audit-group">
            Filter by area
          </label>
          <FormSelect
            id="audit-group"
            options={GROUP_OPTIONS}
            value={group || "all"}
            onValueChange={(value) =>
              setParam("group", !value || value === "all" ? "" : value)
            }
          />
        </div>
        <div className="sm:w-48">
          <label className="sr-only" htmlFor="audit-actor">
            Filter by team member
          </label>
          <FormSelect
            id="audit-actor"
            options={memberOptions}
            value={actorId || "all"}
            onValueChange={(value) =>
              setParam("actor", !value || value === "all" ? "" : value)
            }
          />
        </div>
        <Input
          aria-label="From date"
          className="h-11 sm:w-40"
          type="date"
          value={from}
          onChange={(event) => setParam("from", event.target.value)}
        />
        <Input
          aria-label="To date"
          className="h-11 sm:w-40"
          type="date"
          value={to}
          onChange={(event) => setParam("to", event.target.value)}
        />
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
