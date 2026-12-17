import { useMemo } from "react";
import { ArrowRight, ChevronRight, Sparkles, TruckElectric } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import EmptyState from "@/components/ui/empty-state";
import LocationFilter from "@/components/ui/location-filter";
import { Skeleton } from "@/components/ui/skeleton";
import { useProducts } from "@/features/products/api";
import { useDefaultStoreId } from "@/features/stores/api";
import { useTransfers, useTransferSuggestions } from "@/features/transfers/api";
import { TRANSFER_STATUS_CLASSES, TRANSFER_STATUS_LABELS } from "@/lib/status";
import { formatRelativeTime } from "@/lib/utils";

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
  const { storesQuery, defaultStoreId } = useDefaultStoreId();
  const transfersQuery = useTransfers();
  const suggestionsQuery = useTransferSuggestions();
  const suggestions = suggestionsQuery.data?.body ?? [];
  const [searchParams, setSearchParams] = useSearchParams();
  const statusParam = searchParams.get("status");
  const statusFilter: StatusFilter = isStatusFilter(statusParam)
    ? statusParam
    : "all";
  // "all" is an explicit choice; no param means the main location applies.
  const storeIdParam = searchParams.get("storeId");
  const effectiveStoreId =
    storeIdParam === "all" ? "" : (storeIdParam ?? defaultStoreId);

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
      transfers.filter(
        (transfer) =>
          (statusFilter === "all" || transfer.status === statusFilter) &&
          (!effectiveStoreId ||
            transfer.fromStoreId === effectiveStoreId ||
            transfer.toStoreId === effectiveStoreId),
      ),
    [effectiveStoreId, statusFilter, transfers],
  );

  const locationName = (storeId: string) =>
    stores.find((store) => store._id === storeId)?.store.location ?? "Location";
  const productName = (id: string) =>
    products.find((product) => product._id === id)?.name ?? "Product";

  const setStoreFilter = (storeId: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set("storeId", storeId || "all");
      return next;
    });
  };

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
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
            Stock transfers
          </h1>
          <p className="mt-1 text-body text-softGray">
            Move goods between your shop and warehouse, and track what is on
            the way.
          </p>
        </div>
        <ButtonLink
          aria-label="Move stock"
          className="h-11 w-full rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90 sm:w-auto"
          to="/dashboard/transfers/move-stock"
        >
          <TruckElectric aria-hidden="true" />
          Move stock
        </ButtonLink>
      </header>

      {suggestions.length > 0 && (
        <section
          aria-labelledby="rebalance-title"
          className="space-y-3 rounded-2xl border border-status-low/25 bg-amberLight p-4 sm:p-5"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-status-low">
              <Sparkles aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <h2
                className="font-semibold text-mainBlack"
                id="rebalance-title"
              >
                Rebalance stock
              </h2>
              <p className="mt-1 text-body leading-6 text-ink-500">
                These locations will likely run out before a restock arrives,
                and another location has spare stock of the same product.
              </p>
            </div>
          </div>
          <ul className="space-y-2">
            {suggestions.map((suggestion) => {
              const moveParams = new URLSearchParams({
                productId: suggestion.productId,
                fromStoreId: suggestion.from.storeId,
                toStoreId: suggestion.to.storeId,
                quantity: String(suggestion.suggestedQuantity),
              });
              return (
                <li
                  className="rounded-2xl bg-card p-3 sm:p-4"
                  key={`${suggestion.productId}-${suggestion.from.storeId}-${suggestion.to.storeId}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-sm font-semibold text-mainBlack">
                      {suggestion.productName}
                    </p>
                    <span className="shrink-0 rounded-full bg-status-low-bg px-2 py-0.5 text-micro font-medium text-status-low">
                      ~{suggestion.to.daysOfStockLeft} day
                      {suggestion.to.daysOfStockLeft === 1 ? "" : "s"} left
                    </span>
                  </div>
                  <p className="mt-1 text-caption leading-5 text-ink-500">
                    Move {suggestion.suggestedQuantity}{" "}
                    {suggestion.sellingUnit}
                    {suggestion.suggestedQuantity === 1 ? "" : "s"} from{" "}
                    {suggestion.from.location} (
                    {suggestion.from.quantity.toLocaleString()} in stock) to{" "}
                    {suggestion.to.location} (
                    {suggestion.to.quantity.toLocaleString()} left, restock
                    takes {suggestion.to.leadTimeDays} day
                    {suggestion.to.leadTimeDays === 1 ? "" : "s"}).
                  </p>
                  <ButtonLink
                    className="mt-2 h-11 rounded-full px-3"
                    to={`/dashboard/transfers/move-stock?${moveParams.toString()}`}
                    variant="outline"
                  >
                    Move stock
                    <ArrowRight aria-hidden="true" />
                  </ButtonLink>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* <h2 className="font-semibold text-mainBlack">Transfer history</h2> */}
          {transfers.length > 0 && (
            <div
              aria-label="Filter transfers by status"
              className="flex flex-wrap gap-1.5"
              role="group"
            >
              {STATUS_FILTERS.map((status) => (
                <button
                  aria-pressed={statusFilter === status}
                  className={`min-h-11 rounded-full px-3 text-micro font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen ${
                    statusFilter === status
                      ? "bg-primary text-primary-foreground"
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
          {stores.length > 0 && (
            <LocationFilter
              hideLabel
              isError={storesQuery.isError}
              isPending={storesQuery.isPending}
              onChange={setStoreFilter}
              stores={stores}
              value={effectiveStoreId}
            />
          )}
        </div>

        {transfersQuery.isPending ? (
          <div
            aria-hidden="true"
            className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3"
          >
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton className="h-32 rounded-2xl" key={index} />
            ))}
          </div>
        ) : transfersQuery.isError ? (
          <p className="text-body text-destructive" role="alert">
            Could not load your transfers. Refresh and try again.
          </p>
        ) : transfers.length === 0 ? (
          <EmptyState
            action={
              <ButtonLink
                className="h-11 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
                to="/dashboard/transfers/move-stock"
              >
                <TruckElectric aria-hidden="true" />
                Move stock
              </ButtonLink>
            }
            description="Move stock between your shops and warehouses. A transfer leaves the source once it’s marked on the way and lands here when it’s received."
            icon={TruckElectric}
            title="No transfers yet"
          />
        ) : visibleTransfers.length === 0 ? (
          <EmptyState
            action={
              <Button
                className="h-11 rounded-full px-5"
                onClick={() => setStatusFilter("all")}
                type="button"
                variant="outline"
              >
                Show all transfers
              </Button>
            }
            description="Nothing is in this stage right now."
            icon={TruckElectric}
            title={`No ${FILTER_LABELS[statusFilter].toLowerCase()} transfers`}
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {visibleTransfers.map((transfer) => {
              const eta = transfer.expectedArrivalAt;
              const showEta = transfer.status === "in_transit" && eta;
              return (
                <li className="min-w-0" key={transfer._id}>
                  <Link
                    className="flex h-full flex-col gap-3 rounded-2xl border border-border-soft bg-card p-4 shadow-card transition-colors hover:border-ink-200 hover:bg-surface-subtle/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
                    to={`/dashboard/transfers/${encodeURIComponent(transfer._id)}`}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="flex flex-wrap items-center gap-2 text-body font-semibold text-mainBlack">
                        <span className="truncate">
                          {productName(transfer.productId)}
                          {transfer.variantKey && ` · ${transfer.variantKey}`}
                        </span>
                        <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-micro font-medium text-ink-500">
                          {transfer.reference}
                        </span>
                      </p>
                      <p className="flex flex-wrap items-center gap-2 text-caption text-ink-500">
                        {locationName(transfer.fromStoreId)}
                        <ArrowRight aria-hidden="true" className="size-3" />
                        {locationName(transfer.toStoreId)} · {transfer.quantity}{" "}
                        {transfer.condition}
                      </p>
                      {showEta && (
                        <p
                          className={`text-caption font-medium ${
                            isOverdue(eta)
                              ? "text-status-out"
                              : "text-status-low"
                          }`}
                        >
                          {isOverdue(eta) ? "ETA passed " : "Arriving "}
                          {formatRelativeTime(eta)}
                        </p>
                      )}
                    </div>
                    <div className="mt-auto flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2 py-1 text-micro font-medium ${TRANSFER_STATUS_CLASSES[transfer.status]}`}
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
