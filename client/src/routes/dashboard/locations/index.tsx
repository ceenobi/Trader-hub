import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Building2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Star,
  Store,
  Trash2,
  Warehouse,
} from "lucide-react";
import { toast } from "sonner";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import ActionBtn from "@/components/ui/actionBtn";
import { ButtonLink } from "@/components/ui/button-link";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Modal from "@/components/ui/modal";
import { getAllProductsForStore } from "@/features/products/api";
import ProductPageSkeleton from "@/features/products/product-page-skeleton";
import {
  useArchiveStore,
  useCreateLocation,
  useDeleteStore,
  useSetDefaultStore,
  useStores,
  useUpdateStore,
} from "@/features/stores/api";
import { useTransfers } from "@/features/transfers/api";
import { getSessionQuery } from "@/middlewares/auth";
import { createStoreSchema, STORE_CATEGORY_TYPES } from "@/lib/validations";
import type { ProductListItem, StoreCategory, StoreSummary } from "@/types";

type ShopType = StoreSummary["store"]["shop"];

type LocationMetrics = {
  items: number;
  stockValueKobo: number;
  lowStock: number;
};

const getLocationMetrics = (
  storeId: string,
  products: ProductListItem[],
): LocationMetrics =>
  products.reduce<LocationMetrics>(
    (metrics, product) => {
      const locationStock = product.stockByLocation.find(
        (stock) => stock.storeId === storeId,
      );
      if (!locationStock) return metrics;

      metrics.items += 1;
      const quantity = locationStock.quantity;
      if (locationStock.status === "low") metrics.lowStock += 1;

      if (product.hasVariants) {
        metrics.stockValueKobo += product.variants.reduce((total, variant) => {
          const variantStock = variant.stockByLocation.find(
            (stock) => stock.storeId === storeId,
          );
          return (
            total +
            (variantStock?.quantity ?? 0) * variant.prices.retailPriceKobo
          );
        }, 0);
      } else {
        metrics.stockValueKobo += quantity * product.prices.retailPriceKobo;
      }

      return metrics;
    },
    { items: 0, stockValueKobo: 0, lowStock: 0 },
  );

const formatCompactStockValue = (valueKobo: number) => {
  const naira = valueKobo / 100;
  if (naira >= 1_000_000) {
    return `₦${Number((naira / 1_000_000).toFixed(2))}m`;
  }
  if (naira >= 1_000) {
    return `₦${Number((naira / 1_000).toFixed(1))}k`;
  }
  return `₦${naira.toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
};

function LocationCard({
  store,
  isMain,
  canSetDefault,
  canManage,
  isSettingDefault,
  isArchiving,
  incomingCount,
  onEdit,
  onDelete,
  onSetDefault,
  onArchive,
}: {
  store: StoreSummary;
  isMain: boolean;
  canSetDefault: boolean;
  canManage: boolean;
  isSettingDefault: boolean;
  isArchiving: boolean;
  incomingCount: number;
  onEdit: (store: StoreSummary) => void;
  onDelete: (store: StoreSummary) => void;
  onSetDefault: (store: StoreSummary) => void;
  onArchive: (store: StoreSummary) => void;
}) {
  const productsQuery = useQuery({
    queryKey: ["products", "location-summary", store._id],
    queryFn: () => getAllProductsForStore(store._id),
  });
  const products = productsQuery.data ?? [];
  const metrics = getLocationMetrics(store._id, products);
  const isWarehouse = store.store.shop === "warehouse";
  const isArchived = Boolean(store.archivedAt);
  const Icon = isWarehouse ? Warehouse : Store;
  const cardTone = isArchived
    ? "archived"
    : isMain
      ? "primary"
      : isWarehouse
        ? "warehouse"
        : "shop";
  const cardClasses =
    cardTone === "primary"
      ? "border-brand-forest bg-brand-forest text-white"
      : cardTone === "warehouse"
        ? "border-surface-warm bg-surface-warm text-mainBlack"
        : cardTone === "archived"
          ? "border-dashed border-softGray/40 bg-surface-subtle text-mainBlack"
          : "border-border-soft bg-white text-mainBlack";
  const hoverClasses =
    cardTone === "primary"
      ? "hover:border-brand-forest-hover hover:bg-brand-forest-hover"
      : "hover:border-brand-soft hover:bg-surface-subtle";
  const iconClasses =
    cardTone === "primary"
      ? "bg-white/15 text-brand-soft"
      : cardTone === "warehouse"
        ? "bg-white text-warm-ink"
        : "bg-brand-soft text-mainGreen";
  const dividerClasses =
    cardTone === "primary"
      ? "border-white/20"
      : cardTone === "warehouse"
        ? "border-warm-ink/15"
        : "border-border-soft";
  const mutedClasses =
    cardTone === "primary" ? "text-white/70" : "text-softGray";
  const metricValueClass = productsQuery.isPending
    ? "—"
    : formatCompactStockValue(metrics.stockValueKobo);
  const lowStockValue = productsQuery.isPending
    ? "—"
    : metrics.lowStock.toLocaleString();

  return (
    <li className="space-y-2">
      <ButtonLink
        aria-label={`View ${store.store.location}`}
        className={`flex min-h-52 w-full flex-col items-stretch justify-start rounded-3xl border p-5 text-left shadow-sm transition-colors ${hoverClasses} ${cardClasses}`}
        to={`/dashboard/locations/${encodeURIComponent(store._id)}`}
        variant="ghost"
      >
        <span className="flex items-center justify-between gap-3">
          <span
            className={`grid size-10 shrink-0 place-items-center rounded-xl ${iconClasses}`}
          >
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <span className="flex flex-wrap items-center justify-end gap-1.5">
            {incomingCount > 0 && (
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                  cardTone === "primary"
                    ? "bg-white/15 text-white"
                    : "bg-status-low-bg text-status-low"
                }`}
              >
                {incomingCount} incoming
              </span>
            )}
            {isArchived ? (
              <span className="rounded-full bg-surface-subtle px-3 py-1 text-xs font-semibold text-softGray">
                Archived
              </span>
            ) : (
              isMain && (
                <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-status-healthy">
                  Main
                </span>
              )
            )}
          </span>
        </span>
        <span className="mt-4 min-w-0">
          <span className="block truncate text-base font-semibold">
            {store.store.location}
          </span>
          <span className={`mt-1 block truncate text-xs ${mutedClasses}`}>
            {isWarehouse ? "Warehouse" : "Shop"} · {store.store.landmark}
          </span>
        </span>
        <span
          className={`mt-auto grid grid-cols-3 gap-3 border-t pt-3 ${dividerClasses}`}
        >
          <span>
            <span className="block font-semibold">
              {productsQuery.isPending ? "—" : metrics.items.toLocaleString()}
            </span>
            <span className={`mt-0.5 block text-[0.7rem] ${mutedClasses}`}>
              items
            </span>
          </span>
          <span>
            <span className="block truncate font-semibold">
              {productsQuery.isError ? "—" : metricValueClass}
            </span>
            <span className={`mt-0.5 block text-[0.7rem] ${mutedClasses}`}>
              value
            </span>
          </span>
          <span>
            <span className="block font-semibold">
              {productsQuery.isError ? "—" : lowStockValue}
            </span>
            <span className={`mt-0.5 block text-[0.7rem] ${mutedClasses}`}>
              running low
            </span>
          </span>
        </span>
      </ButtonLink>
      {productsQuery.isError && (
        <p className="px-1 text-xs text-destructive" role="alert">
          Could not load this location’s stock summary.
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {isArchived ? (
          canManage && (
            <Button
              aria-label={`Restore ${store.store.location}`}
              className="size-11 rounded-full text-mainGreen"
              disabled={isArchiving}
              onClick={() => onArchive(store)}
              type="button"
              variant="outline"
              title={`Restore ${store.store.location}`}
            >
              <ArchiveRestore aria-hidden="true" />
            </Button>
          )
        ) : (
          <>
            {canSetDefault && !isMain && (
              <Button
                aria-label={`Set ${store.store.location} as default location`}
                className="size-11 rounded-full text-mainGreen"
                disabled={isSettingDefault}
                onClick={() => onSetDefault(store)}
                type="button"
                variant="outline"
                title={`Set ${store.store.location} as default location`}
              >
                <Star aria-hidden="true" />
              </Button>
            )}
            <Button
              aria-label={`Edit ${store.store.location}`}
              className="size-11 rounded-full text-softGray"
              onClick={() => onEdit(store)}
              type="button"
              variant="outline"
              title={`Edit ${store.store.location}`}
            >
              <Pencil aria-hidden="true" />
            </Button>
            {canManage && (
              <Button
                aria-label={`Archive ${store.store.location}`}
                className="size-11 rounded-full text-softGray"
                disabled={isArchiving}
                onClick={() => onArchive(store)}
                type="button"
                variant="outline"
                title={`Archive ${store.store.location}`}
              >
                <Archive aria-hidden="true" />
              </Button>
            )}
          </>
        )}
        <Button
          aria-label={`Delete ${store.store.location}`}
          className="size-11 rounded-full text-status-out"
          onClick={() => onDelete(store)}
          type="button"
          variant="outline"
          title={`Delete ${store.store.location}`}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}

export default function Locations() {
  const [searchParams, setSearchParams] = useSearchParams();
  const showArchived = searchParams.get("archived") === "true";
  const search = searchParams.get("q") ?? "";
  const typeFilter = searchParams.get("type") ?? "all";

  const storesQuery = useStores(showArchived);
  const sessionQuery = useQuery(getSessionQuery());
  const transfersQuery = useTransfers();
  const createLocation = useCreateLocation();
  const updateStore = useUpdateStore();
  const deleteStore = useDeleteStore();
  const setDefaultStore = useSetDefaultStore();
  const archiveStore = useArchiveStore();
  const stores = storesQuery.data?.body ?? [];
  const tenantRole = sessionQuery.data?.tenantRole;
  const isOwner = tenantRole === "owner";
  const canManage = isOwner || tenantRole === "manager";

  const incomingByStore = useMemo(() => {
    const counts = new Map<string, number>();
    for (const transfer of transfersQuery.data?.body ?? []) {
      if (transfer.status !== "in_transit") continue;
      counts.set(transfer.toStoreId, (counts.get(transfer.toStoreId) ?? 0) + 1);
    }
    return counts;
  }, [transfersQuery.data]);

  const visibleStores = stores.filter((store) => {
    const matchesType = typeFilter === "all" || store.store.shop === typeFilter;
    const term = search.trim().toLowerCase();
    const matchesSearch =
      !term ||
      [store.store.location, store.store.landmark, store.businessName].some(
        (value) => value.toLowerCase().includes(term),
      );
    return matchesType && matchesSearch;
  });

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === "all" || (key === "archived" && value === "false")) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    setSearchParams(next, { replace: true });
  };

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<StoreSummary | null>(null);
  const [shop, setShop] = useState<ShopType>("shop");
  const [location, setLocation] = useState("");
  const [landmark, setLandmark] = useState("");
  const [threshold, setThreshold] = useState("10");
  const [deleting, setDeleting] = useState<StoreSummary | null>(null);
  const [businessName, setBusinessName] = useState("");
  const [businessCategories, setBusinessCategories] = useState<StoreCategory[]>(
    [],
  );
  const [businessAddress, setBusinessAddress] = useState("");

  const openCreate = () => {
    setEditing(null);
    setShop("shop");
    setLocation("");
    setLandmark("");
    setThreshold("10");
    setBusinessName(stores[0]?.businessName ?? "");
    setBusinessCategories(stores[0]?.category ?? []);
    setBusinessAddress(stores[0]?.address ?? "");
    setShowForm(true);
  };

  const openEdit = (store: StoreSummary) => {
    setEditing(store);
    setShop(store.store.shop);
    setLocation(store.store.location);
    setLandmark(store.store.landmark);
    setThreshold(String(store.lowStockThreshold ?? 10));
    setShowForm(true);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = createStoreSchema.safeParse({
      businessName: stores[0]?.businessName ?? businessName,
      category: stores[0]?.category ?? businessCategories,
      address: stores[0]?.address ?? businessAddress,
      store: { shop, location, landmark },
      lowStockThreshold: Number(threshold),
    });
    if (!parsed.success) {
      toast.error(
        parsed.error.issues[0]?.message ?? "Check the location details.",
      );
      return;
    }

    const payload = {
      store: parsed.data.store,
      lowStockThreshold: parsed.data.lowStockThreshold,
    };

    if (editing) {
      updateStore.mutate(
        { storeId: editing._id, data: payload },
        {
          onSuccess: (response) => {
            toast.success(response.message);
            setShowForm(false);
          },
          onError: (error) => toast.error(error.message),
        },
      );
      return;
    }

    createLocation.mutate(
      {
        ...parsed.data,
        lowStockThreshold: parsed.data.lowStockThreshold,
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          setShowForm(false);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  const confirmDelete = () => {
    if (!deleting) return;
    deleteStore.mutate(deleting._id, {
      onSuccess: (response) => {
        toast.success(response.message);
        setDeleting(null);
      },
      onError: (error) => toast.error(error.message),
    });
  };

  const markDefault = (store: StoreSummary) => {
    setDefaultStore.mutate(store._id, {
      onSuccess: (response) => toast.success(response.message),
      onError: (error) => toast.error(error.message),
    });
  };

  const toggleArchive = (store: StoreSummary) => {
    archiveStore.mutate(
      { storeId: store._id, archived: !store.archivedAt },
      {
        onSuccess: (response) => toast.success(response.message),
        onError: (error) => toast.error(error.message),
      },
    );
  };

  const busy = createLocation.isPending || updateStore.isPending;

  return (
    <div className="container mx-auto px-4 pb-8 space-y-8">
      <header className="hidden lg:flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-softGray">Inventory</p>
          <h1 className="text-xl font-semibold text-mainBlack lg:text-2xl">
            Locations
          </h1>
        </div>
        <Button
          className="h-11 w-full rounded-full bg-mainGreen px-4 text-white hover:bg-mainGreen/90 sm:w-auto"
          onClick={openCreate}
          type="button"
        >
          <Plus aria-hidden="true" />
          Add location
        </Button>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <span className="sr-only">Search locations</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-softGray"
          />
          <Input
            aria-label="Search locations"
            className="h-11 rounded-xl border-border-soft bg-white pl-10"
            onChange={(event) => updateParam("q", event.currentTarget.value)}
            placeholder="Search by name, landmark, or business"
            type="search"
            value={search}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(["all", "shop", "warehouse"] as const).map((option) => (
            <Button
              aria-pressed={typeFilter === option}
              className="h-11 rounded-full"
              key={option}
              onClick={() => updateParam("type", option)}
              type="button"
              variant={typeFilter === option ? "default" : "outline"}
            >
              {option === "all"
                ? "All"
                : option === "shop"
                  ? "Shops"
                  : "Warehouses"}
            </Button>
          ))}
          <Button
            aria-pressed={showArchived}
            className="h-11 rounded-full"
            onClick={() =>
              updateParam("archived", showArchived ? "false" : "true")
            }
            type="button"
            variant={showArchived ? "default" : "outline"}
          >
            {showArchived ? "Viewing archived" : "Archived"}
          </Button>
        </div>
      </div>

      {showForm && (
        <section className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
          <h2 className="font-semibold text-mainBlack">
            {editing ? `Edit ${editing.store.location}` : "Add a location"}
          </h2>
          <form className="space-y-4" onSubmit={submit}>
            {stores.length === 0 && (
              <div className="space-y-4 border-b border-border-soft pb-5">
                <h3 className="text-sm font-semibold text-mainBlack">
                  Business details
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label className="mb-1.5" htmlFor="location-business-name">
                      Business name
                    </Label>
                    <Input
                      className="h-11 rounded-xl border-border-soft bg-white"
                      id="location-business-name"
                      onChange={(event) =>
                        setBusinessName(event.currentTarget.value)
                      }
                      placeholder="Your business name"
                      value={businessName}
                    />
                  </div>
                  <div>
                    <Label
                      className="mb-1.5"
                      htmlFor="location-business-address"
                    >
                      Business address
                    </Label>
                    <Input
                      className="h-11 rounded-xl border-border-soft bg-white"
                      id="location-business-address"
                      onChange={(event) =>
                        setBusinessAddress(event.currentTarget.value)
                      }
                      placeholder="Street address"
                      value={businessAddress}
                    />
                  </div>
                </div>
                <fieldset>
                  <legend className="mb-2 text-sm font-medium text-mainBlack">
                    What do you sell?
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {STORE_CATEGORY_TYPES.map((category) => {
                      const selected = businessCategories.includes(category);
                      return (
                        <Button
                          key={category}
                          aria-pressed={selected}
                          className={
                            selected
                              ? "bg-mainGreen text-white hover:bg-mainGreen/90"
                              : ""
                          }
                          onClick={() =>
                            setBusinessCategories((current) =>
                              selected
                                ? current.filter((item) => item !== category)
                                : [...current, category],
                            )
                          }
                          type="button"
                          variant={selected ? "default" : "outline"}
                        >
                          {category.charAt(0).toUpperCase() + category.slice(1)}
                        </Button>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
            )}

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-mainBlack">
                Type of place
              </legend>
              <div className="flex flex-wrap gap-2">
                {(["shop", "warehouse"] as const).map((option) => (
                  <Button
                    aria-pressed={shop === option}
                    disabled={busy}
                    key={option}
                    onClick={() => setShop(option)}
                    type="button"
                    variant={shop === option ? "default" : "outline"}
                  >
                    {option === "shop" ? (
                      <Building2 aria-hidden="true" />
                    ) : (
                      <Warehouse aria-hidden="true" />
                    )}
                    {option === "shop" ? "Stall or Shop" : "Warehouse"}
                  </Button>
                ))}
              </div>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label className="mb-1.5" htmlFor="location-name">
                  Location name
                </Label>
                <Input
                  className="h-11 rounded-xl border-border-soft bg-white"
                  id="location-name"
                  onChange={(event) => setLocation(event.currentTarget.value)}
                  placeholder="e.g. Balogun Main Stall"
                  type="text"
                  value={location}
                />
              </div>
              <div>
                <Label className="mb-1.5" htmlFor="location-landmark">
                  Landmark
                </Label>
                <Input
                  className="h-11 rounded-xl border-border-soft bg-white"
                  id="location-landmark"
                  onChange={(event) => setLandmark(event.currentTarget.value)}
                  placeholder="e.g. Beside the central gate"
                  type="text"
                  value={landmark}
                />
              </div>
              <div>
                <Label className="mb-1.5" htmlFor="location-threshold">
                  Low-stock threshold
                </Label>
                <Input
                  className="h-11 rounded-xl border-border-soft bg-white tabular-nums"
                  id="location-threshold"
                  min="0"
                  onChange={(event) => setThreshold(event.currentTarget.value)}
                  step="1"
                  type="number"
                  value={threshold}
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                disabled={busy}
                onClick={() => setShowForm(false)}
                type="button"
                variant="outline"
              >
                Cancel
              </Button>
              <ActionBtn
                className="bg-mainGreen text-white hover:bg-mainGreen/90"
                loading={busy}
                text={busy ? "Saving…" : editing ? "Save changes" : "Add location"}
                type="submit"
              />
            </div>
          </form>
        </section>
      )}

      {storesQuery.isPending ? (
        <ProductPageSkeleton variant="locations" />
      ) : storesQuery.isError ? (
        <p className="text-sm text-destructive" role="alert">
          Could not load your locations. Refresh and try again.
        </p>
      ) : stores.length === 0 && !showArchived ? (
        <section className="flex min-h-104 flex-col items-center justify-center rounded-[2rem] border border-dashed border-softGray/40 bg-white px-6 py-10 text-center">
          <div aria-hidden="true" className="relative mb-7 h-36 w-52">
            <div className="absolute left-3 top-5 h-28 w-36 -rotate-6 rounded-[1.75rem] bg-surface-warm" />
            <div className="absolute left-12 top-1 h-28 w-36 rounded-[1.75rem] border border-border-soft bg-white p-5 shadow-sm">
              <div className="space-y-2.5 pt-1">
                <div className="h-3 w-20 rounded-full bg-border-soft" />
                <div className="h-3 w-24 rounded-full bg-border-soft" />
                <div className="h-3 w-14 rounded-full bg-border-soft" />
              </div>
            </div>
            <div className="absolute bottom-0 right-5 grid size-16 place-items-center rounded-full bg-warm-ink text-white shadow-sm">
              <MapPin className="size-7" strokeWidth={2.2} />
            </div>
          </div>
          <h2 className="text-xl font-semibold text-mainBlack">
            No locations yet
          </h2>
          <p className="mt-2 max-w-md text-sm leading-6 text-softGray sm:text-base">
            Add your warehouse or another stall to track stock in each place and
            move goods between them.
          </p>
          <Button
            className="mt-6 h-12 rounded-full bg-mainGreen px-5 text-white hover:bg-mainGreen/90"
            onClick={openCreate}
            type="button"
          >
            <Plus aria-hidden="true" />
            Add location
          </Button>
        </section>
      ) : visibleStores.length === 0 ? (
        <section className="rounded-3xl border border-dashed border-softGray/40 bg-white p-8 text-center text-sm text-softGray">
          {showArchived
            ? "No archived locations."
            : "No locations match your search."}
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleStores.map((store) => (
            <LocationCard
              canManage={canManage}
              canSetDefault={isOwner}
              incomingCount={incomingByStore.get(store._id) ?? 0}
              isArchiving={
                archiveStore.isPending &&
                archiveStore.variables?.storeId === store._id
              }
              isMain={store.isDefault}
              isSettingDefault={setDefaultStore.isPending}
              key={store._id}
              onArchive={toggleArchive}
              onDelete={setDeleting}
              onEdit={openEdit}
              onSetDefault={markDefault}
              store={store}
            />
          ))}
          {!showArchived && (
            <li>
            <Button
              className="flex min-h-52 w-full flex-col items-center justify-center gap-3 rounded-3xl border border-dashed border-softGray/40 bg-transparent px-5 text-center text-mainBlack transition-colors hover:border-brand-soft hover:bg-white"
              onClick={openCreate}
              type="button"
              variant="ghost"
            >
              <span className="grid size-11 place-items-center rounded-full bg-brand-soft text-mainGreen">
                <Plus aria-hidden="true" className="size-5" />
              </span>
              <span className="text-sm font-semibold">
                Add a stall or warehouse
              </span>
              <span className="text-xs text-softGray">
                Track stock separately at each place
              </span>
            </Button>
          </li>
          )}
        </ul>
      )}

      <Modal
        description="This location cannot be deleted if any product stock or transfer still uses it."
        isOpen={deleting !== null}
        setIsOpen={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.store.location ?? "location"}?`}
      >
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          <Button
            onClick={() => setDeleting(null)}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="bg-status-out text-white hover:bg-status-out/90"
            disabled={deleteStore.isPending}
            onClick={confirmDelete}
            type="button"
          >
            Delete location
          </Button>
        </div>
      </Modal>
    </div>
  );
}
