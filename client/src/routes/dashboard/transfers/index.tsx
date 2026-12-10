import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronRight, TruckElectric } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { ButtonLink } from "@/components/ui/button-link";
import { useProducts } from "@/features/products/api";
import { useTransfers } from "@/features/transfers/api";
import { api } from "@/lib/api";
import {
  TRANSFER_STATUS_CLASSES,
  TRANSFER_STATUS_LABELS,
} from "@/lib/status";
import { formatRelativeTime } from "@/lib/utils";
import type { StoreListResponse } from "@/types";

const STATUS_FILTERS = [
  "all",
  "requested",
  "in_transit",
  "received",
  "cancelled",
] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number];

const FILTER_LABELS: Record<StatusFilter, string> = {
  all: "All",
  ...TRANSFER_STATUS_LABELS,
};

const isStatusFilter = (value: string | null): value is StatusFilter =>
  STATUS_FILTERS.includes(value as StatusFilter);

const isOverdue = (value?: string) =>
  Boolean(value && new Date(value).getTime() < Date.now());

export default function Transfers() {
  const productsQuery = useProducts({ limit: 100 });
  const storesQuery = useQuery({
    queryKey: ["tenant-stores"],
    queryFn: () => api.get<StoreListResponse["body"]>("/stores"),
  });
  const transfersQuery = useTransfers();
  const [searchParams, setSearchParams] = useSearchParams();
  const statusParam = searchParams.get("status");
  const statusFilter: StatusFilter = isStatusFilter(statusParam)
    ? statusParam
    : "all";

  const products = useMemo(
    () => productsQuery.data?.body.items ?? [],
    [productsQuery.data],
  );
  const stores = storesQuery.data?.body ?? [];
  const transfers = useMemo(
    () => transfersQuery.data?.body ?? [],
    [transfersQuery.data],
  );
  const visibleTransfers = useMemo(
    () =>
      statusFilter === "all"
        ? transfers
        : transfers.filter((transfer) => transfer.status === statusFilter),
    [statusFilter, transfers],
  );

  const locationName = (storeId: string) =>
    stores.find((store) => store._id === storeId)?.store.location ?? "Location";
  const productName = (id: string) =>
    products.find((product) => product._id === id)?.name ?? "Product";

  const setStatusFilter = (status: StatusFilter) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (status === "all") next.delete("status");
        else next.set("status", status);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="hidden lg:flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-softGray">Inventory</p>
          <h1 className="text-xl font-semibold text-mainBlack lg:text-2xl">
            Stock transfers
          </h1>
        </div>
        <ButtonLink
          aria-label="Move stock"
          className="h-11 w-full rounded-full bg-mainGreen px-4 text-white hover:bg-mainGreen/90 sm:w-auto"
          to="/dashboard/transfers/move-stock"
        >
          <TruckElectric aria-hidden="true" />
          Move stock
        </ButtonLink>
      </header>

      <section className="space-y-3 rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-mainBlack">Transfer history</h2>
          {transfers.length > 0 && (
            <div
              aria-label="Filter transfers by status"
              className="flex flex-wrap gap-1.5"
              role="group"
            >
              {STATUS_FILTERS.map((status) => (
                <button
                  aria-pressed={statusFilter === status}
                  className={`min-h-10 rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen ${
                    statusFilter === status
                      ? "bg-mainGreen text-white"
                      : "border border-border-soft text-softGray hover:bg-surface-subtle hover:text-mainBlack"
                  }`}
                  key={status}
                  onClick={() => setStatusFilter(status)}
                  type="button"
                >
                  {FILTER_LABELS[status]}
                </button>
              ))}
            </div>
          )}
        </div>

        {transfers.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-softGray/40 bg-surface-subtle px-6 py-12 text-center">
            <img
              alt=""
              aria-hidden="true"
              className="h-32 w-auto sm:h-36"
              height={187}
              src="/no-transfer.png"
              width={250}
            />
            <h3 className="mt-5 text-lg font-semibold text-mainBlack">
              No transfers yet
            </h3>
            <p className="mt-2 max-w-sm text-sm leading-6 text-softGray">
              Move stock between your shops and warehouses. A transfer leaves
              the source once it’s marked on the way and lands here when it’s
              received.
            </p>
            <ButtonLink
              className="mt-6 h-11 rounded-full bg-mainGreen px-5 text-white hover:bg-mainGreen/90"
              to="/dashboard/transfers/move-stock"
            >
              <TruckElectric aria-hidden="true" />
              Move stock
            </ButtonLink>
          </div>
        ) : visibleTransfers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-softGray/40 bg-surface-subtle px-6 py-10 text-center">
            <p className="text-sm font-medium text-mainBlack">
              No {FILTER_LABELS[statusFilter].toLowerCase()} transfers.
            </p>
            <button
              className="mt-3 min-h-10 rounded-full px-4 text-sm font-semibold text-mainGreen hover:underline"
              onClick={() => setStatusFilter("all")}
              type="button"
            >
              Show all transfers
            </button>
          </div>
        ) : (
          <ul className="space-y-2">
            {visibleTransfers.map((transfer) => {
              const eta = transfer.expectedArrivalAt;
              const showEta = transfer.status === "in_transit" && eta;
              return (
                <li key={transfer._id}>
                  <Link
                    className="flex flex-col gap-3 rounded-2xl border border-border-soft p-4 transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen sm:flex-row sm:items-center sm:justify-between"
                    to={`/dashboard/transfers/${encodeURIComponent(transfer._id)}`}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-mainBlack">
                        <span className="truncate">
                          {productName(transfer.productId)}
                          {transfer.variantKey && ` · ${transfer.variantKey}`}
                        </span>
                        <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-xs font-medium text-softGray">
                          {transfer.reference}
                        </span>
                      </p>
                      <p className="flex flex-wrap items-center gap-2 text-xs text-softGray">
                        {locationName(transfer.fromStoreId)}
                        <ArrowRight aria-hidden="true" className="size-3" />
                        {locationName(transfer.toStoreId)} · {transfer.quantity}{" "}
                        {transfer.condition}
                      </p>
                      {showEta && (
                        <p
                          className={`text-xs font-medium ${
                            isOverdue(eta) ? "text-status-out" : "text-status-low"
                          }`}
                        >
                          {isOverdue(eta) ? "ETA passed " : "Arriving "}
                          {formatRelativeTime(eta)}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-medium ${TRANSFER_STATUS_CLASSES[transfer.status]}`}
                      >
                        {TRANSFER_STATUS_LABELS[transfer.status]}
                      </span>
                      <ChevronRight
                        aria-hidden="true"
                        className="size-4 text-softGray"
                      />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
