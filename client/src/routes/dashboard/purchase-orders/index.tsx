import { useEffect, useMemo, useState } from "react";
import {
  ClipboardList,
  PackagePlus,
  Plus,
  Search,
  X,
} from "lucide-react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import DataTable, {
  type DataTableColumn,
} from "@/components/ui/data-table";
import EmptyState from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  usePurchaseOrders,
  useRestockSuggestions,
} from "@/features/purchase-orders/api";
import { useSupplier } from "@/features/suppliers/api";
import { purchaseOrderPrefillPath } from "@/lib/purchase-order";
import {
  PURCHASE_ORDER_STATUS_CLASSES,
  PURCHASE_ORDER_STATUS_LABELS,
} from "@/lib/status";
import { formatDate, formatKobo } from "@/lib/utils";
import type {
  PurchaseOrderListItem,
  PurchaseOrderStatus,
  RestockReason,
} from "@/types";

const STATUS_FILTERS: Array<{
  value: "all" | PurchaseOrderStatus;
  label: string;
}> = [
  { value: "all", label: "All" },
  { value: "draft", label: "Draft" },
  { value: "ordered", label: "Ordered" },
  { value: "partially_received", label: "Part received" },
  { value: "received", label: "Received" },
  { value: "cancelled", label: "Cancelled" },
];

const RESTOCK_REASON_LABELS: Record<RestockReason, string> = {
  out_of_stock: "Out of stock",
  below_threshold: "Low stock",
  run_out_before_lead_time: "Running out soon",
};

const isStatusFilter = (
  value: string | null,
): value is "all" | PurchaseOrderStatus =>
  STATUS_FILTERS.some((option) => option.value === value);

function PurchaseOrderCard({ order }: { order: PurchaseOrderListItem }) {
  const percent =
    order.orderedQuantity > 0
      ? Math.min(
          100,
          Math.round((order.receivedQuantity / order.orderedQuantity) * 100),
        )
      : 0;
  return (
    <div className="space-y-3 rounded-2xl border border-border-soft bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-body font-semibold text-mainBlack">
            {order.reference}
          </p>
          <p className="truncate text-caption text-ink-500">
            {order.supplier.name} · {formatDate(order.createdAt)}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-micro font-medium ${PURCHASE_ORDER_STATUS_CLASSES[order.status]}`}
        >
          {PURCHASE_ORDER_STATUS_LABELS[order.status]}
        </span>
      </div>
      <div className="flex items-end justify-between gap-3 border-t border-border-soft pt-3 text-body">
        <span>
          <span className="block font-semibold tabular-nums text-mainBlack">
            {formatKobo(order.subtotalKobo)}
          </span>
          <span className="text-micro text-ink-500">
            {order.itemCount} {order.itemCount === 1 ? "line" : "lines"} ·{" "}
            {order.store.location}
          </span>
        </span>
        <span className="text-right">
          <span className="block font-semibold tabular-nums text-mainBlack">
            {order.receivedQuantity}/{order.orderedQuantity}
          </span>
          <span className="text-micro text-ink-500">received</span>
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-subtle">
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function PurchaseOrderListSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden rounded-2xl border border-border-soft bg-card"
    >
      <div className="hidden md:block">
        <div className="flex h-12 items-center gap-6 border-b border-border-soft bg-surface-subtle px-4">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-3 w-24" />
          <Skeleton className="ml-auto h-3 w-20" />
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-3 w-16" />
        </div>
        {Array.from({ length: 5 }, (_, index) => (
          <div
            className="flex h-16 items-center gap-6 border-b border-border-soft px-4 last:border-b-0"
            key={index}
          >
            <div className="space-y-2">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-2.5 w-32" />
            </div>
            <Skeleton className="h-3 w-24" />
            <Skeleton className="ml-auto h-3 w-16" />
            <Skeleton className="h-3 w-14" />
            <Skeleton className="h-6 w-20 rounded-full" />
          </div>
        ))}
      </div>
      <div className="space-y-3 p-3 md:hidden">
        {Array.from({ length: 3 }, (_, index) => (
          <div className="space-y-4 rounded-2xl border border-border-soft p-4" key={index}>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-3 w-36" />
              </div>
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
            <Skeleton className="h-1.5 w-full rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function PurchaseOrders() {
  const [searchParams, setSearchParams] = useSearchParams();
  const statusParam = searchParams.get("status");
  const status: "all" | PurchaseOrderStatus = isStatusFilter(statusParam)
    ? statusParam
    : "all";
  const supplierId = searchParams.get("supplierId") ?? "";

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timeoutId);
  }, [searchInput]);

  const ordersQuery = usePurchaseOrders({
    search,
    ...(status !== "all" && { status }),
    ...(supplierId && { supplierId }),
    page,
    limit: pageSize,
  });
  const supplierQuery = useSupplier(supplierId);
  const suggestionsQuery = useRestockSuggestions();
  const suggestions = suggestionsQuery.data?.body ?? [];
  const orders = ordersQuery.data?.body.orders ?? [];
  const pagination = ordersQuery.data?.body.pagination;

  const setParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams);
    if (!value || value === "all") params.delete(key);
    else params.set(key, value);
    setSearchParams(params, { replace: true });
    setPage(1);
  };

  const hasFilters = Boolean(
    search || status !== "all" || supplierId,
  );

  const clearFilters = () => {
    setSearchInput("");
    setSearch("");
    setPage(1);
    const params = new URLSearchParams(searchParams);
    params.delete("status");
    params.delete("supplierId");
    setSearchParams(params, { replace: true });
  };

  const columns = useMemo<DataTableColumn<PurchaseOrderListItem>[]>(
    () => [
      {
        id: "order",
        header: "Order",
        cell: ({ row }) => (
          <div className="flex min-w-36 flex-col">
            <span className="truncate font-semibold text-mainBlack">
              {row.original.reference}
            </span>
            <span className="truncate text-xs text-softGray">
              {row.original.supplier.name}
            </span>
          </div>
        ),
      },
      {
        id: "store",
        header: "Deliver to",
        cell: ({ row }) => (
          <span className="text-sm text-mainBlack">
            {row.original.store.location}
          </span>
        ),
      },
      {
        id: "progress",
        header: "Received",
        cell: ({ row }) => {
          const percent =
            row.original.orderedQuantity > 0
              ? Math.min(
                  100,
                  Math.round(
                    (row.original.receivedQuantity /
                      row.original.orderedQuantity) *
                      100,
                  ),
                )
              : 0;
          return (
            <div className="min-w-24">
              <span className="text-sm tabular-nums text-mainBlack">
                {row.original.receivedQuantity}/
                {row.original.orderedQuantity}
              </span>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          );
        },
      },
      {
        id: "total",
        header: () => <span className="block text-right">Total</span>,
        cell: ({ row }) => (
          <span className="block text-right font-semibold tabular-nums text-mainBlack">
            {formatKobo(row.original.subtotalKobo)}
          </span>
        ),
      },
      {
        id: "date",
        header: "Date",
        cell: ({ row }) => (
          <span className="text-sm text-mainBlack">
            {formatDate(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => (
          <span
            className={`inline-flex shrink-0 rounded-full px-2.5 py-1 text-micro font-medium ${PURCHASE_ORDER_STATUS_CLASSES[row.original.status]}`}
          >
            {PURCHASE_ORDER_STATUS_LABELS[row.original.status]}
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
            Purchase orders
          </h1>
          <p className="mt-1 text-body text-softGray">
            Order stock from suppliers and receive it into a location.
          </p>
        </div>
        <ButtonLink
          className="h-11 w-full rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90 sm:w-auto"
          to="/dashboard/purchase-orders/new"
        >
          <Plus aria-hidden="true" />
          New purchase order
        </ButtonLink>
      </header>

      {suggestions.length > 0 && (
        <section
          aria-labelledby="restock-title"
          className="space-y-3 rounded-2xl border border-status-low/25 bg-amberLight p-4 sm:p-5"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-status-low">
              <PackagePlus aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-semibold text-mainBlack" id="restock-title">
                Restock suggestions
              </h2>
              <p className="mt-1 text-body leading-6 text-ink-500">
                Locations that are out, low, or likely to run out before a
                delivery arrives. Suggested quantities subtract stock already
                on open purchase orders.
              </p>
            </div>
          </div>
          <ul className="space-y-2">
            {suggestions.map((suggestion) => (
              <li
                className="rounded-2xl bg-card p-3 sm:p-4"
                key={`${suggestion.productId}:${suggestion.storeId}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-sm font-semibold text-mainBlack">
                    {suggestion.productName}
                  </p>
                  <span className="shrink-0 rounded-full bg-status-low-bg px-2 py-0.5 text-micro font-medium text-status-low">
                    {RESTOCK_REASON_LABELS[suggestion.reason]}
                  </span>
                </div>
                <p className="mt-1 text-caption leading-5 text-ink-500">
                  Order{" "}
                  <span className="font-semibold text-mainBlack">
                    {suggestion.suggestedQuantity} {suggestion.sellingUnit}
                    {suggestion.suggestedQuantity === 1 ? "" : "s"}
                  </span>{" "}
                  for {suggestion.location} ({suggestion.quantity} in stock
                  {suggestion.basis === "velocity" &&
                  suggestion.daysOfStockLeft !== null
                    ? `, about ${suggestion.daysOfStockLeft} day${
                        suggestion.daysOfStockLeft === 1 ? "" : "s"
                      } left at ${suggestion.perDay.toFixed(1)} ${
                        suggestion.sellingUnit
                      }/day`
                    : `, restock takes ${suggestion.leadTimeDays} day${
                        suggestion.leadTimeDays === 1 ? "" : "s"
                      }`}
                  ).
                  {suggestion.incomingQuantity > 0 &&
                    ` ${suggestion.incomingQuantity} already on order.`}
                  {suggestion.lastSupplier &&
                    ` Last supplier: ${suggestion.lastSupplier.name}.`}
                </p>
                <ButtonLink
                  className="mt-2 h-11 rounded-full px-3"
                  to={purchaseOrderPrefillPath(suggestion)}
                  variant="outline"
                >
                  Create purchase order
                  <Plus aria-hidden="true" />
                </ButtonLink>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <span className="sr-only">Search purchase orders</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-softGray"
          />
          <Input
            aria-label="Search purchase orders"
            className="h-11 rounded-full border-border-soft bg-card pl-10 pr-11"
            onChange={(event) => setSearchInput(event.currentTarget.value)}
            placeholder="Search by PO number or supplier"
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
          aria-label="Filter purchase orders"
          className="flex flex-wrap gap-2"
          role="group"
        >
          {STATUS_FILTERS.map((option) => (
            <Button
              aria-pressed={status === option.value}
              className="h-11 rounded-full px-4"
              key={option.value}
              onClick={() => setParam("status", option.value)}
              type="button"
              variant={status === option.value ? "default" : "outline"}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>

      {supplierId && (
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-full bg-surface-subtle px-3 py-1.5 text-caption text-mainBlack">
            Supplier:{" "}
            <span className="font-semibold">
              {supplierQuery.data?.body.supplier.name ?? "Selected supplier"}
            </span>
            <button
              aria-label="Clear supplier filter"
              className="grid size-6 place-items-center rounded-full hover:bg-card"
              onClick={() => setParam("supplierId", "")}
              type="button"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </span>
        </div>
      )}

      {ordersQuery.isPending ? (
        <PurchaseOrderListSkeleton />
      ) : ordersQuery.isError ? (
        <p className="text-sm text-destructive" role="alert">
          Could not load your purchase orders. Refresh and try again.
        </p>
      ) : orders.length === 0 ? (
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
                to="/dashboard/purchase-orders/new"
              >
                <Plus aria-hidden="true" />
                New purchase order
              </ButtonLink>
            )
          }
          description={
            hasFilters
              ? "Try a different PO number, supplier, or filter."
              : "Create an order for a supplier, then mark it received when the goods arrive to add them to your stock."
          }
          icon={ClipboardList}
          title={hasFilters ? "No purchase orders match" : "No purchase orders yet"}
        />
      ) : (
        <DataTable
          columns={columns}
          data={orders}
          getRowHref={(order) =>
            `/dashboard/purchase-orders/${encodeURIComponent(order._id)}`
          }
          getRowId={(order) => order._id}
          getRowLabel={(order) => order.reference}
          onPageChange={setPage}
          onPageSizeChange={(nextPageSize) => {
            setPageSize(nextPageSize);
            setPage(1);
          }}
          page={page}
          pageSize={pageSize}
          renderMobileCard={(order) => <PurchaseOrderCard order={order} />}
          totalRows={pagination?.total ?? 0}
        />
      )}
    </div>
  );
}
