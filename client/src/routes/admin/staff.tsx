import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { Search, SearchX, ShieldAlert, UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import DataTable, { type DataTableColumn } from "@/components/ui/data-table";
import EmptyState from "@/components/ui/empty-state";
import { FormSelect } from "@/components/ui/form-select";
import { Input } from "@/components/ui/input";
import {
  AdminErrorState,
  AdminPageHeader,
  AdminRefreshButton,
  AdminStaffCard,
  AdminTableSkeleton,
  FilterField,
  FlagBadge,
  StaffRoleBadge,
  StaffStatusBadge,
} from "@/features/admin/components";
import { useAdminQueryGuard, useAdminStaff } from "@/features/admin/api";
import {
  CreateStaffDialog,
  StaffManageDialog,
} from "@/features/admin/staff-controls";
import { canManageStaffControls } from "@/lib/admin-staff";
import {
  DEFAULT_ADMIN_LIMIT,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  STAFF_STATUSES,
  STAFF_STATUS_LABELS,
  parseStaffFilters,
  type AdminStaffFilters,
} from "@/lib/admin";
import { formatDate, formatDateTime } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type { AdminStaffListItem } from "@/types";

const ROLE_FILTER_OPTIONS = [
  { name: "All roles", id: "all" },
  ...STAFF_ROLES.map((role) => ({
    name: STAFF_ROLE_LABELS[role],
    id: role,
  })),
];

const STATUS_FILTER_OPTIONS = [
  { name: "All statuses", id: "all" },
  ...STAFF_STATUSES.map((status) => ({
    name: STAFF_STATUS_LABELS[status],
    id: status,
  })),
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
        <FilterField id="staff-search" label="Search staff">
          <Input
            className="h-11 bg-card"
            id="staff-search"
            onChange={(event) => setValue(event.currentTarget.value)}
            placeholder="Name or email"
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

export default function AdminStaffPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters: AdminStaffFilters = parseStaffFilters(searchParams);
  const staffQuery = useAdminStaff(filters);
  useAdminQueryGuard(staffQuery.error);
  const sessionQuery = useQuery(getSessionQuery());
  const session = sessionQuery.data ?? null;
  const canManage = canManageStaffControls(session);
  const [createOpen, setCreateOpen] = useState(false);
  const [managing, setManaging] = useState<AdminStaffListItem | null>(null);

  const data = staffQuery.data;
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

  const hasFilters = Boolean(filters.search || filters.role || filters.status);

  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    ["search", "role", "status", "page"].forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
  };

  const manageButton = (item: AdminStaffListItem) => (
    <Button
      aria-label={`Manage ${item.name}`}
      className="h-11 rounded-full"
      onClick={() => setManaging(item)}
      type="button"
      variant="outline"
    >
      Manage
    </Button>
  );

  const columns: DataTableColumn<AdminStaffListItem>[] = [
    {
      id: "staff",
      header: "Staff",
      cell: ({ row }) => {
        const isSelf = row.original.id === session?._id;
        return (
          <div className="flex min-w-48 max-w-72 flex-col">
            <span className="truncate text-body font-semibold text-foreground">
              {row.original.name}
              {isSelf && (
                <span className="ml-1.5 text-caption font-medium text-muted-foreground">
                  (You)
                </span>
              )}
            </span>
            <span className="truncate text-caption text-muted-foreground">
              {row.original.email}
            </span>
            <span className="text-caption text-muted-foreground">
              Added {formatDate(row.original.createdAt)}
            </span>
          </div>
        );
      },
    },
    {
      id: "role",
      header: "Role",
      cell: ({ row }) => <StaffRoleBadge role={row.original.role} />,
    },
    {
      id: "status",
      header: "Status",
      cell: ({ row }) => (
        <StaffStatusBadge suspended={row.original.isSuspended} />
      ),
    },
    {
      id: "security",
      header: "Security",
      cell: ({ row }) => (
        <div className="flex flex-col items-start gap-1">
          <FlagBadge
            active={row.original.twoFactorEnabled}
            activeLabel="2FA enabled"
            inactiveLabel="2FA not set up"
          />
          <FlagBadge
            active={row.original.emailVerified}
            activeLabel="Email verified"
            inactiveLabel="Email unverified"
          />
        </div>
      ),
    },
    {
      id: "lastLogin",
      header: "Last sign-in",
      cell: ({ row }) => (
        <span className="text-caption text-muted-foreground">
          {row.original.lastLoginAt
            ? formatDateTime(row.original.lastLoginAt)
            : "Never"}
        </span>
      ),
    },
  ];

  if (canManage) {
    columns.push({
      id: "actions",
      header: "Actions",
      cell: ({ row }) => manageButton(row.original),
    });
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        actions={
          <>
            <AdminRefreshButton
              loading={staffQuery.isFetching}
              onClick={() => void staffQuery.refetch()}
            />
            {canManage && (
              <Button
                className="h-11 rounded-full"
                onClick={() => setCreateOpen(true)}
                type="button"
              >
                <UserPlus aria-hidden="true" />
                Add staff
              </Button>
            )}
          </>
        }
        description={
          data
            ? `${total} ${total === 1 ? "staff account" : "staff accounts"} match the current view.`
            : "Platform staff accounts with admin console access. Trader team members never appear here."
        }
        title="Staff"
      />

      {session && !canManage && (
        <div className="flex items-start gap-2.5 rounded-xl border border-border-soft bg-surface-subtle px-4 py-3 text-caption leading-5 text-muted-foreground">
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Read-only access. Only a super admin can add staff or change roles,
            access, sessions, or two-factor authentication.
          </span>
        </div>
      )}

      <section
        aria-label="Staff filters"
        className="rounded-2xl border border-border-soft bg-card p-4 shadow-card sm:p-5"
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
          <SearchForm
            initial={filters.search ?? ""}
            key={filters.search ?? ""}
            onSearch={(value) => setParam("search", value)}
          />
          <div className="grid grid-cols-2 gap-3 lg:contents">
            <FilterField id="staff-role" label="Role">
              <FormSelect
                id="staff-role"
                onValueChange={(value) =>
                  setParam("role", !value || value === "all" ? "" : value)
                }
                options={ROLE_FILTER_OPTIONS}
                value={filters.role ?? "all"}
              />
            </FilterField>
            <FilterField id="staff-status" label="Status">
              <FormSelect
                id="staff-status"
                onValueChange={(value) =>
                  setParam("status", !value || value === "all" ? "" : value)
                }
                options={STATUS_FILTER_OPTIONS}
                value={filters.status ?? "all"}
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
              <SearchX aria-hidden="true" />
              Clear
            </Button>
          )}
        </div>
      </section>

      {staffQuery.isPending ? (
        <AdminTableSkeleton label="Loading staff" rows={6} />
      ) : staffQuery.isError ? (
        <AdminErrorState
          message={
            staffQuery.error instanceof Error
              ? staffQuery.error.message
              : "The staff directory could not be loaded."
          }
          onRetry={() => void staffQuery.refetch()}
          title="Could not load staff"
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
            ) : canManage ? (
              <Button
                className="h-11 rounded-full"
                onClick={() => setCreateOpen(true)}
                type="button"
              >
                <UserPlus aria-hidden="true" />
                Add staff
              </Button>
            ) : undefined
          }
          description={
            hasFilters
              ? "Try a different name, email, role, or access status."
              : canManage
                ? "Add the first platform staff account to give someone access to the admin console."
                : "Platform staff accounts will appear here once a super admin adds one."
          }
          icon={hasFilters ? SearchX : Users}
          title={
            hasFilters ? "No staff match these filters" : "No platform staff yet"
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={items}
          getRowId={(item) => item.id}
          onPageChange={setPage}
          onPageSizeChange={setLimit}
          page={filters.page}
          pageSize={filters.limit}
          renderMobileCard={(item) => (
            <AdminStaffCard
              action={canManage ? manageButton(item) : undefined}
              isSelf={item.id === session?._id}
              item={item}
            />
          )}
          totalRows={total}
        />
      )}

      {createOpen && (
        <CreateStaffDialog onClose={() => setCreateOpen(false)} />
      )}
      {managing && (
        <StaffManageDialog
          actorId={session?._id}
          key={managing.id}
          onClose={() => setManaging(null)}
          staff={managing}
        />
      )}
    </div>
  );
}
