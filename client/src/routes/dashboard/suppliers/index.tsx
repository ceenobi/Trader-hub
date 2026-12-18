import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  UserMinus,
  X,
} from "lucide-react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import DataTable, {
  type DataTableColumn,
} from "@/components/ui/data-table";
import EmptyState from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import Modal from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import SupplierForm from "@/features/suppliers/supplier-form";
import {
  useCreateSupplier,
  useDeactivateSupplier,
  useSuppliers,
  useUpdateSupplier,
  type SupplierListParams,
} from "@/features/suppliers/api";
import { formatDate } from "@/lib/utils";
import type { SupplierSummary } from "@/types";

const STATUS_FILTERS: Array<{
  value: NonNullable<SupplierListParams["status"]>;
  label: string;
}> = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
];

function SupplierCard({
  supplier,
  onEdit,
  onToggleActive,
}: {
  supplier: SupplierSummary;
  onEdit: (supplier: SupplierSummary) => void;
  onToggleActive: (supplier: SupplierSummary) => void;
}) {
  return (
    <div className="space-y-3 rounded-2xl border border-border-soft bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-body font-semibold text-mainBlack">
            {supplier.name}
          </p>
          <p className="truncate text-caption text-ink-500">
            {supplier.phone}
            {supplier.email ? ` · ${supplier.email}` : ""}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-micro font-medium ${
            supplier.isActive
              ? "bg-status-healthy-bg text-status-healthy"
              : "bg-surface-subtle text-softGray"
          }`}
        >
          {supplier.isActive ? "Active" : "Inactive"}
        </span>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-border-soft pt-3 text-caption text-ink-500">
        <span>
          {supplier.openOrderCount} open{" "}
          {supplier.openOrderCount === 1 ? "order" : "orders"}
        </span>
        <span>
          {supplier.lastOrderAt
            ? `Last order ${formatDate(supplier.lastOrderAt)}`
            : "No orders yet"}
        </span>
      </div>
      <div className="flex gap-2">
        <Button
          className="h-11 flex-1 rounded-full"
          onClick={() => onEdit(supplier)}
          type="button"
          variant="outline"
        >
          <Pencil aria-hidden="true" />
          Edit
        </Button>
        <Button
          className={`h-11 flex-1 rounded-full ${
            supplier.isActive ? "text-status-out" : ""
          }`}
          onClick={() => onToggleActive(supplier)}
          type="button"
          variant="outline"
        >
          {supplier.isActive ? (
            <UserMinus aria-hidden="true" />
          ) : (
            <RotateCcw aria-hidden="true" />
          )}
          {supplier.isActive ? "Deactivate" : "Reactivate"}
        </Button>
      </div>
    </div>
  );
}

function SupplierListSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden rounded-2xl border border-border-soft bg-card"
    >
      <div className="hidden md:block">
        <div className="flex h-12 items-center gap-6 border-b border-border-soft bg-surface-subtle px-4">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-3 w-24" />
          <Skeleton className="ml-auto h-3 w-14" />
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-3 w-16" />
        </div>
        {Array.from({ length: 5 }, (_, index) => (
          <div
            className="flex h-16 items-center gap-6 border-b border-border-soft px-4 last:border-b-0"
            key={index}
          >
            <div className="space-y-2">
              <Skeleton className="h-3 w-36" />
              <Skeleton className="h-2.5 w-24" />
            </div>
            <Skeleton className="h-3 w-32" />
            <Skeleton className="ml-auto h-3 w-16" />
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-6 w-16 rounded-full" />
          </div>
        ))}
      </div>
      <div className="space-y-3 p-3 md:hidden">
        {Array.from({ length: 3 }, (_, index) => (
          <div className="space-y-4 rounded-2xl border border-border-soft p-4" key={index}>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
            <Skeleton className="h-10 w-full rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Suppliers() {
  const [searchParams, setSearchParams] = useSearchParams();
  const statusParam = searchParams.get("status");
  const status: NonNullable<SupplierListParams["status"]> =
    statusParam === "active" || statusParam === "inactive"
      ? statusParam
      : "all";
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [formTarget, setFormTarget] = useState<"new" | SupplierSummary | null>(
    null,
  );
  const [deactivateTarget, setDeactivateTarget] =
    useState<SupplierSummary | null>(null);

  const createSupplier = useCreateSupplier();
  const updateSupplier = useUpdateSupplier();
  const {
    mutate: toggleActiveMutate,
    isPending: togglingActive,
  } = useUpdateSupplier();
  const deactivateSupplier = useDeactivateSupplier();

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timeoutId);
  }, [searchInput]);

  const suppliersQuery = useSuppliers({
    search,
    status,
    page,
    limit: pageSize,
  });
  const suppliers = suppliersQuery.data?.body.suppliers ?? [];
  const pagination = suppliersQuery.data?.body.pagination;

  const setStatus = (next: NonNullable<SupplierListParams["status"]>) => {
    const params = new URLSearchParams(searchParams);
    if (next === "all") params.delete("status");
    else params.set("status", next);
    setSearchParams(params, { replace: true });
    setPage(1);
  };

  const clearFilters = () => {
    setSearchInput("");
    setSearch("");
    setPage(1);
    const params = new URLSearchParams(searchParams);
    params.delete("status");
    setSearchParams(params, { replace: true });
  };

  const handleToggleActive = useCallback(
    (supplier: SupplierSummary) => {
      if (supplier.isActive) {
        setDeactivateTarget(supplier);
        return;
      }
      toggleActiveMutate(
        { supplierId: supplier._id, data: { isActive: true } },
        {
          onSuccess: (response) => toast.success(response.message),
          onError: (error) => toast.error(error.message),
        },
      );
    },
    [toggleActiveMutate],
  );

  const columns = useMemo<DataTableColumn<SupplierSummary>[]>(
    () => [
      {
        id: "supplier",
        header: "Supplier",
        cell: ({ row }) => (
          <div className="flex min-w-40 flex-col">
            <span className="truncate font-semibold text-mainBlack">
              {row.original.name}
            </span>
            <span className="truncate text-xs text-softGray">
              {row.original.phone}
            </span>
          </div>
        ),
      },
      {
        id: "contact",
        header: "Contact",
        cell: ({ row }) => (
          <div className="flex min-w-36 flex-col">
            <span className="truncate text-sm text-mainBlack">
              {row.original.email ?? "No email"}
            </span>
            <span className="truncate text-xs text-softGray">
              {row.original.address ?? "No address"}
            </span>
          </div>
        ),
      },
      {
        id: "openOrders",
        header: () => <span className="block text-right">Open orders</span>,
        cell: ({ row }) => (
          <span className="block text-right text-sm tabular-nums text-mainBlack">
            {row.original.openOrderCount}
          </span>
        ),
      },
      {
        id: "lastOrder",
        header: "Last order",
        cell: ({ row }) => (
          <span className="text-sm text-mainBlack">
            {row.original.lastOrderAt
              ? formatDate(row.original.lastOrderAt)
              : "No orders yet"}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => (
          <span
            className={`inline-flex shrink-0 rounded-full px-2.5 py-1 text-micro font-medium ${
              row.original.isActive
                ? "bg-status-healthy-bg text-status-healthy"
                : "bg-surface-subtle text-softGray"
            }`}
          >
            {row.original.isActive ? "Active" : "Inactive"}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            <Button
              aria-label={`Edit ${row.original.name}`}
              className="size-11 rounded-full"
              onClick={() => setFormTarget(row.original)}
              type="button"
              variant="ghost"
            >
              <Pencil aria-hidden="true" />
            </Button>
            <Button
              aria-label={
                row.original.isActive
                  ? `Deactivate ${row.original.name}`
                  : `Reactivate ${row.original.name}`
              }
              className={`size-11 rounded-full ${
                row.original.isActive ? "text-status-out" : ""
              }`}
              disabled={togglingActive}
              onClick={() => handleToggleActive(row.original)}
              type="button"
              variant="ghost"
            >
              {row.original.isActive ? (
                <UserMinus aria-hidden="true" />
              ) : (
                <RotateCcw aria-hidden="true" />
              )}
            </Button>
          </div>
        ),
      },
    ],
    [handleToggleActive, togglingActive],
  );

  const hasFilters = Boolean(search || status !== "all");
  const editing = formTarget && formTarget !== "new" ? formTarget : null;
  const isFormOpen = formTarget !== null;

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
            Suppliers
          </h1>
          <p className="mt-1 text-body text-softGray">
            Who you buy stock from, and the orders still on the way.
          </p>
        </div>
        <Button
          className="h-11 w-full rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90 sm:w-auto"
          onClick={() => setFormTarget("new")}
          type="button"
        >
          <Plus aria-hidden="true" />
          Add supplier
        </Button>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <span className="sr-only">Search suppliers</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-softGray"
          />
          <Input
            aria-label="Search suppliers"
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
        <div
          aria-label="Filter suppliers"
          className="flex flex-wrap gap-2"
          role="group"
        >
          {STATUS_FILTERS.map((option) => (
            <Button
              aria-pressed={status === option.value}
              className="h-11 rounded-full px-4"
              key={option.value}
              onClick={() => setStatus(option.value)}
              type="button"
              variant={status === option.value ? "default" : "outline"}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>

      {suppliersQuery.isPending ? (
        <SupplierListSkeleton />
      ) : suppliersQuery.isError ? (
        <p className="text-sm text-destructive" role="alert">
          Could not load your suppliers. Refresh and try again.
        </p>
      ) : suppliers.length === 0 ? (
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
              <Button
                className="h-11 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
                onClick={() => setFormTarget("new")}
                type="button"
              >
                <Plus aria-hidden="true" />
                Add supplier
              </Button>
            )
          }
          description={
            hasFilters
              ? "Try a different name, phone, or filter."
              : "Add the wholesalers and distributors you buy from, then raise a purchase order when you need stock."
          }
          icon={Building2}
          title={hasFilters ? "No suppliers match" : "No suppliers yet"}
        />
      ) : (
        <DataTable
          columns={columns}
          data={suppliers}
          getRowId={(supplier) => supplier._id}
          getRowLabel={(supplier) => supplier.name}
          onPageChange={setPage}
          onPageSizeChange={(nextPageSize) => {
            setPageSize(nextPageSize);
            setPage(1);
          }}
          page={page}
          pageSize={pageSize}
          renderMobileCard={(supplier) => (
            <SupplierCard
              onEdit={setFormTarget}
              onToggleActive={handleToggleActive}
              supplier={supplier}
            />
          )}
          totalRows={pagination?.total ?? 0}
        />
      )}

      <Modal
        description={
          editing
            ? "Update the supplier's contact details."
            : "Add a wholesaler or distributor you buy stock from."
        }
        isOpen={isFormOpen}
        setIsOpen={(open) => {
          if (!open) setFormTarget(null);
        }}
        title={editing ? "Edit supplier" : "Add supplier"}
      >
        {isFormOpen && (
          <SupplierForm
            initial={editing ?? undefined}
            isSaving={
              createSupplier.isPending || updateSupplier.isPending
            }
            key={editing?._id ?? "new"}
            onCancel={() => setFormTarget(null)}
            onSubmit={(values) => {
              if (editing) {
                updateSupplier.mutate(
                  { supplierId: editing._id, data: values },
                  {
                    onSuccess: (response) => {
                      toast.success(response.message);
                      setFormTarget(null);
                    },
                    onError: (error) => toast.error(error.message),
                  },
                );
                return;
              }
              createSupplier.mutate(values, {
                onSuccess: (response) => {
                  toast.success(response.message);
                  setFormTarget(null);
                },
                onError: (error) => toast.error(error.message),
              });
            }}
            submitLabel={editing ? "Save changes" : "Add supplier"}
          />
        )}
      </Modal>

      <Modal
        description="Inactive suppliers stay in your order history but cannot receive new purchase orders."
        isOpen={deactivateTarget !== null}
        setIsOpen={(open) => {
          if (!open) setDeactivateTarget(null);
        }}
        title={
          deactivateTarget
            ? `Deactivate ${deactivateTarget.name}?`
            : "Deactivate supplier?"
        }
      >
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          <Button
            className="h-11 rounded-full"
            onClick={() => setDeactivateTarget(null)}
            type="button"
            variant="outline"
          >
            Keep supplier
          </Button>
          <Button
            className="h-11 rounded-full bg-status-out text-white hover:bg-status-out/90 dark:text-lime-ink"
            disabled={deactivateSupplier.isPending}
            onClick={() => {
              if (!deactivateTarget) return;
              deactivateSupplier.mutate(deactivateTarget._id, {
                onSuccess: (response) => {
                  toast.success(response.message);
                  setDeactivateTarget(null);
                },
                onError: (error) => toast.error(error.message),
              });
            }}
            type="button"
          >
            {deactivateSupplier.isPending ? "Deactivating…" : "Deactivate"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
