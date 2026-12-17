import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DataTableColumn } from "@/components/ui/data-table";
import DataTable from "@/components/ui/data-table";
import EmptyState from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Input } from "@/components/ui/input";
import StatBlock from "@/components/ui/stat-block";
import StatStrip from "@/components/ui/stat-strip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProducts, useRestoreProduct } from "@/features/products/api";
import ProductPageSkeleton from "@/features/products/product-page-skeleton";
import { api } from "@/lib/api";
import { formatKobo } from "@/lib/utils";
import { STOCK_TONE_CLASSES } from "@/lib/status";
import { getSessionQuery } from "@/middlewares/auth";
import type {
  ProductListItem,
  ProductStockFilter,
  ProductStockStatus,
  StoreListResponse,
} from "@/types";
import {
  Archive,
  Boxes,
  ImagePlus,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  TriangleAlert,
  Van,
} from "lucide-react";
import { toast } from "sonner";
import { useLocation, Outlet, useSearchParams } from "react-router";

const addProductClass =
  "rounded-full bg-primary text-primary-foreground hover:bg-primary/90";

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50] as const;

const getProductStatus = (
  product: ProductListItem,
  locationNames: Map<string, string>,
) => {
  if (product.stockStatus === "healthy") {
    return { label: "Healthy", tone: "healthy" as ProductStockStatus };
  }

  const flaggedStock = product.stockByLocation.find(
    (stock) => stock.status === "low" || stock.status === "out",
  );
  const locationName = flaggedStock
    ? (locationNames.get(flaggedStock.storeId) ?? "location")
    : "location";

  if (product.stockStatus === "out") {
    return {
      label: `Out at ${locationName}`,
      tone: "out" as ProductStockStatus,
    };
  }

  return {
    label: `Low at ${locationName}`,
    tone: "low" as ProductStockStatus,
  };
};

function ProductStatusBadge({
  product,
  locationNames,
}: {
  product: ProductListItem;
  locationNames: Map<string, string>;
}) {
  const status = getProductStatus(product, locationNames);
  const toneClass = STOCK_TONE_CLASSES[status.tone];

  return (
    <span
      className={`inline-flex min-h-8 max-w-full items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${toneClass}`}
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-current"
      />
      <span className="truncate">{status.label}</span>
    </span>
  );
}

export default function Products() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const isProductsSubpage = location.pathname.startsWith(
    "/dashboard/products/",
  );
  const [showArchived, setShowArchived] = useState(false);
  const productsQuery = useProducts({ limit: 100, archived: showArchived });
  const archivedQuery = useProducts({ limit: 1, archived: true });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE_OPTIONS[0]);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  // null = nothing chosen yet, so the main location applies once stores load.
  // "" = the trader explicitly chose "All locations".
  const [storeId, setStoreId] = useState<string | null>(() =>
    searchParams.get("storeId"),
  );
  const [stockStatus, setStockStatus] = useState<ProductStockFilter>("all");
  const restoreProduct = useRestoreProduct();
  const storesQuery = useQuery({
    queryKey: ["tenant-stores"],
    queryFn: () => api.get<StoreListResponse["body"]>("/stores"),
  });
  const defaultStoreId = useMemo(() => {
    const stores = storesQuery.data?.body ?? [];
    return (stores.find((store) => store.isDefault) ?? stores[0])?._id ?? "";
  }, [storesQuery.data]);
  // Open on the main location; the select still switches to another location
  // or all of them.
  const effectiveStoreId = storeId ?? defaultStoreId;
  const productsListQuery = useProducts(
    {
      page,
      limit: pageSize,
      search: search || undefined,
      storeId: effectiveStoreId || undefined,
      stockStatus,
      archived: showArchived,
    },
    // Wait for the store list so the first request already carries the main
    // location instead of briefly listing every location.
    { enabled: !storesQuery.isPending },
  );
  const sessionQuery = useQuery(getSessionQuery());
  // Cost and margin are owner/manager information; the server omits them for staff.
  const canSeeCost = sessionQuery.data?.tenantRole !== "staff";
  const products = productsQuery.data?.body.items ?? [];
  const listedProducts = productsListQuery.data?.body.items ?? [];
  const pagination = productsListQuery.data?.body.pagination;
  const productSummary = productsQuery.data?.body.summary;
  const archivedCount = archivedQuery.data?.body.pagination.total ?? 0;
  const locationsCount = storesQuery.data?.body.length ?? 0;
  const locationNames = useMemo(
    () =>
      new Map(
        (storesQuery.data?.body ?? []).map((store) => [
          store._id,
          store.store.location,
        ]),
      ),
    [storesQuery.data],
  );
  const stockValue =
    productsQuery.data &&
    productsQuery.data.body.pagination.total <= products.length
      ? products.reduce(
          (total, product) =>
            total + product.quantityInStock * product.prices.retailPriceKobo,
          0,
        )
      : null;

  const handleRestore = useCallback(
    (productId: string) => {
      restoreProduct.mutate(productId, {
        onSuccess: (response) => {
          toast.success(response.message);
          // Leave the archived view so the restored product appears in the list.
          setShowArchived(false);
          setPage(1);
        },
        onError: (error) => toast.error(error.message),
      });
    },
    [restoreProduct],
  );

  const toggleArchived = () => {
    setShowArchived((current) => !current);
    setPage(1);
  };

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timeoutId);
  }, [searchInput]);

  const productColumns = useMemo<DataTableColumn<ProductListItem>[]>(
    () => [
      {
        id: "product",
        header: "Product",
        cell: ({ row }) => {
          const product = row.original;
          const coverImage = product.images[0];
          const damaged = product.stockByLocation.reduce(
            (total, stock) => total + (stock.damagedQuantity ?? 0),
            0,
          );
          return (
            <div className="flex min-w-48 items-center gap-3">
              {coverImage ? (
                <img
                  alt=""
                  className="size-11 shrink-0 rounded-xl border border-border-soft object-cover"
                  src={coverImage.url}
                />
              ) : (
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface-subtle text-softGray">
                  <ImagePlus aria-hidden="true" className="size-5" />
                </span>
              )}
              <span className="min-w-0">
                <span className="block truncate font-semibold text-mainBlack">
                  {product.name}
                </span>
                <span className="block text-xs capitalize text-softGray">
                  per {product.sellingUnit}
                </span>
                {(product.hasVariants || damaged > 0) && (
                  <span className="block text-xs text-softGray">
                    {product.hasVariants &&
                      `${product.variants.length} variants`}
                    {product.hasVariants && damaged > 0 && " · "}
                    {damaged > 0 && `${damaged} damaged`}
                  </span>
                )}
                {product.archivedAt && (
                  <button
                    aria-label={`Restore ${product.name}`}
                    className="mt-1 inline-flex items-center gap-1 rounded-full bg-status-healthy-bg px-2 py-0.5 text-xs font-medium text-status-healthy"
                    disabled={restoreProduct.isPending}
                    onClick={() => handleRestore(product._id)}
                    type="button"
                  >
                    <RotateCcw aria-hidden="true" className="size-3" />
                    Archived · Restore
                  </button>
                )}
              </span>
            </div>
          );
        },
      },
      {
        id: "retailPrice",
        header: () => <span className="block text-right">Retail price</span>,
        cell: ({ row }) => (
          <span className="block text-right font-medium text-mainBlack">
            {formatKobo(row.original.prices.retailPriceKobo)}
          </span>
        ),
      },
      ...(canSeeCost
        ? [
            {
              id: "profit",
              header: () => (
                <span className="block text-right">Profit</span>
              ),
              cell: ({ row }: { row: { original: ProductListItem } }) => {
                const cost = row.original.costPriceKobo;
                const { prices } = row.original;
                if (cost === undefined) {
                  return (
                    <span className="block text-right text-softGray">—</span>
                  );
                }
                const profitFor = (price: number) => price - cost;
                const retailProfit = profitFor(prices.retailPriceKobo);
                const margin =
                  prices.retailPriceKobo > 0
                    ? Math.round(
                        (retailProfit / prices.retailPriceKobo) * 100,
                      )
                    : null;
                return (
                  <span className="block text-right">
                    <span
                      className={`block font-medium tabular-nums ${
                        retailProfit < 0
                          ? "text-status-out"
                          : "text-mainBlack"
                      }`}
                    >
                      {formatKobo(retailProfit)}
                      {margin !== null && (
                        <span className="ml-1 text-xs font-normal text-softGray">
                          {margin}%
                        </span>
                      )}
                    </span>
                    <span className="block text-micro text-softGray">
                      W {formatKobo(profitFor(prices.semiWholesalePriceKobo))} ·
                      B {formatKobo(profitFor(prices.bulkImporterPriceKobo))}
                    </span>
                  </span>
                );
              },
            },
          ]
        : []),
      {
        id: "total",
        header: () => <span className="block text-center">Total</span>,
        cell: ({ row }) => (
          <span className="block text-center font-medium tabular-nums text-mainBlack">
            {row.original.quantityInStock}
          </span>
        ),
      },
      {
        id: "stockValue",
        header: () => <span className="block text-right">Stock value</span>,
        cell: ({ row }) => (
          <span className="block text-right tabular-nums text-mainBlack">
            {formatKobo(
              row.original.quantityInStock *
                row.original.prices.retailPriceKobo,
            )}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => (
          <ProductStatusBadge
            product={row.original}
            locationNames={locationNames}
          />
        ),
      },
    ],
    [
      handleRestore,
      locationNames,
      restoreProduct.isPending,
      canSeeCost,
    ],
  );

  const renderMobileProduct = (product: ProductListItem) => (
    <article className="space-y-4 rounded-2xl border border-border-soft bg-card p-4">
      <div className="flex min-w-0 items-start gap-3">
        {product.images[0] ? (
          <img
            alt=""
            className="size-14 shrink-0 rounded-xl border border-border-soft object-cover"
            src={product.images[0].thumbnailUrl ?? product.images[0].url}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-surface-subtle text-softGray">
            <ImagePlus aria-hidden="true" className="size-5" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-body font-semibold text-mainBlack">
            {product.name}
          </h2>
          <p className="text-caption capitalize text-ink-500">
            {product.category} · per {product.sellingUnit}
          </p>
          {(product.hasVariants ||
            product.stockByLocation.some(
              (stock) => stock.damagedQuantity > 0,
            )) && (
            <p className="mt-0.5 text-xs text-softGray">
              {product.hasVariants && `${product.variants.length} variants`}
              {product.hasVariants &&
                product.stockByLocation.some(
                  (stock) => stock.damagedQuantity > 0,
                ) &&
                " · "}
              {product.stockByLocation.some(
                (stock) => stock.damagedQuantity > 0,
              ) &&
                `${product.stockByLocation.reduce((total, stock) => total + stock.damagedQuantity, 0)} damaged`}
            </p>
          )}
          {product.archivedAt && (
            <button
              aria-label={`Restore ${product.name}`}
              className="mt-1 inline-flex items-center gap-1 rounded-full bg-status-healthy-bg px-2 py-0.5 text-xs font-medium text-status-healthy"
              disabled={restoreProduct.isPending}
              onClick={() => handleRestore(product._id)}
              type="button"
            >
              <RotateCcw aria-hidden="true" className="size-3" />
              Archived · Restore
            </button>
          )}
        </div>
      </div>
      <div>
        <ProductStatusBadge product={product} locationNames={locationNames} />
      </div>
      <div className="flex items-center justify-between border-y border-border-soft py-3 text-sm">
        <span className="text-softGray">Retail price</span>
        <span className="font-semibold text-mainBlack">
          {formatKobo(product.prices.retailPriceKobo)}
        </span>
      </div>
      {canSeeCost && product.costPriceKobo !== undefined && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-softGray">Profit (retail)</span>
          <span
            className={`font-semibold tabular-nums ${
              product.prices.retailPriceKobo - product.costPriceKobo < 0
                ? "text-status-out"
                : "text-mainBlack"
            }`}
          >
            {formatKobo(product.prices.retailPriceKobo - product.costPriceKobo)}
          </span>
        </div>
      )}
      <div className="flex justify-between text-sm">
        <span className="text-softGray">Stock value</span>
        <span className="font-semibold tabular-nums text-mainBlack">
          {formatKobo(
            product.quantityInStock * product.prices.retailPriceKobo,
          )}
        </span>
      </div>
      <div className="flex justify-between rounded-xl bg-surface-subtle px-3 py-2 text-sm">
        <span className="text-softGray">Total stock</span>
        <span className="font-semibold tabular-nums text-mainBlack">
          {product.quantityInStock}
        </span>
      </div>
    </article>
  );

  return (
    <div
      className={
        isProductsSubpage
          ? ""
          : "container mx-auto space-y-5 px-4 pb-8"
      }
    >
      {isProductsSubpage ? (
        <Outlet />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h1 className="truncate font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
                Products
              </h1>
              <p className="mt-1 text-body text-softGray">
                What you sell, priced and counted across every location.
              </p>
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
              <Button
                aria-pressed={showArchived}
                onClick={toggleArchived}
                variant="outline"
                size="lg"
                className="h-11 w-full shrink-0 whitespace-nowrap rounded-full px-4 sm:w-auto"
              >
                <Archive aria-hidden="true" />
                {showArchived
                  ? "Viewing archived"
                  : `Show archived${archivedCount > 0 ? ` (${archivedCount})` : ""}`}
              </Button>
              <ButtonLink
                size="lg"
                variant="outline"
                className="h-11 w-full shrink-0 whitespace-nowrap rounded-full px-4 sm:w-auto"
                to="/dashboard/transfers"
              >
                <Van aria-hidden="true" />
                Move Stock
              </ButtonLink>
              <ButtonLink
                size="lg"
                className={`${addProductClass} h-11 w-full shrink-0 whitespace-nowrap rounded-full px-4 sm:w-auto`}
                to="/dashboard/products/add"
              >
                <Plus aria-hidden="true" />
                Add Product
              </ButtonLink>
            </div>
          </div>
          <div>
            {productsQuery.isPending ? (
              <ProductPageSkeleton variant="inventory" />
            ) : productsQuery.isError ? (
              <p
                className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
                role="alert"
              >
                Could not load products. Please refresh and try again.
              </p>
            ) : products.length === 0 ? (
              <EmptyState
                action={
                  <div className="flex flex-wrap justify-center gap-3">
                    {showArchived ? (
                      <Button
                        className="h-11 rounded-full px-5"
                        onClick={toggleArchived}
                        variant="outline"
                      >
                        Back to active products
                      </Button>
                    ) : (
                      archivedCount > 0 && (
                        <Button
                          className="h-11 rounded-full px-5"
                          onClick={toggleArchived}
                          variant="outline"
                        >
                          <Archive aria-hidden="true" />
                          View archived products
                        </Button>
                      )
                    )}
                    {!showArchived && (
                      <ButtonLink
                        className={`${addProductClass} h-11 rounded-full px-5`}
                        to="/dashboard/products/add"
                      >
                        <Plus aria-hidden="true" />
                        Add Product
                      </ButtonLink>
                    )}
                  </div>
                }
                description={
                  showArchived
                    ? "Archive a product from its detail page and it will show up here."
                    : archivedCount > 0
                      ? "Restore an archived product to see it here again."
                      : "Add what you sell, with your retail and wholesale prices. Each product takes about a minute."
                }
                icon={Boxes}
                title={
                  showArchived
                    ? "No archived products"
                    : archivedCount > 0
                      ? "All your products are archived"
                      : "No products yet"
                }
              />
            ) : (
              <div className="space-y-4">
                <StatStrip
                  className="xl:grid-cols-3"
                  columns={2}
                  label="Product summary"
                >
                  <StatBlock
                    hint={
                      stockValue === null
                        ? "Value covers catalogs of up to 100 products"
                        : `${productSummary?.totalProducts ?? 0} ${
                            productSummary?.totalProducts === 1
                              ? "product"
                              : "products"
                          }`
                    }
                    icon={Boxes}
                    label="Stock value"
                    tone="brand"
                    value={stockValue === null ? "—" : formatKobo(stockValue)}
                  />

                  <StatBlock
                    hint={
                      (productSummary?.lowStock ?? 0) > 0
                        ? "Across your locations"
                        : "No products running low"
                    }
                    icon={TriangleAlert}
                    label="Running low"
                    tone="low"
                    value={`${productSummary?.lowStock ?? 0} ${
                      (productSummary?.lowStock ?? 0) === 1 ? "item" : "items"
                    }`}
                  />

                  <StatBlock
                    hint="Shops and warehouses"
                    icon={MapPin}
                    label="Locations"
                    value={
                      storesQuery.isPending
                        ? "…"
                        : storesQuery.isError
                          ? "—"
                          : locationsCount
                    }
                  />
                </StatStrip>

                <section aria-label="Product inventory" className="space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <div className="relative min-w-0 flex-1">
                      <Search
                        aria-hidden="true"
                        className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-softGray"
                      />
                      <span className="sr-only">Search products</span>
                      <Input
                        aria-label="Search products"
                        className="h-11 rounded-full pl-10 pr-4"
                        onChange={(event) =>
                          setSearchInput(event.currentTarget.value)
                        }
                        placeholder="Search products"
                        type="search"
                        value={searchInput}
                      />
                    </div>

                    <Select
                      disabled={storesQuery.isPending || storesQuery.isError}
                      onValueChange={(value) => {
                        setStoreId(value === "all" ? "" : (value ?? ""));
                        setPage(1);
                      }}
                      value={effectiveStoreId || "all"}
                    >
                      <SelectTrigger
                        aria-label="Filter by location"
                        className="w-full rounded-full sm:w-44"
                      >
                        <SelectValue>
                          {storesQuery.isError
                            ? "Locations unavailable"
                            : effectiveStoreId
                              ? ((storesQuery.data?.body ?? []).find(
                                  (store) => store._id === effectiveStoreId,
                                )?.store.location ?? "Location")
                              : "All locations"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All locations</SelectItem>
                        {(storesQuery.data?.body ?? []).map((store) => (
                          <SelectItem key={store._id} value={store._id}>
                            {store.store.location}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <div className="flex gap-2">
                      {(["all", "low"] as const).map((filter) => {
                        const selected = stockStatus === filter;
                        return (
                          <Button
                            key={filter}
                            aria-pressed={selected}
                            className={`h-11 flex-1 rounded-full px-5 sm:flex-none ${
                              selected
                                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                                : "border border-border-soft bg-card text-mainBlack hover:bg-surface-subtle"
                            }`}
                            onClick={() => {
                              setStockStatus(filter);
                              setPage(1);
                            }}
                            type="button"
                            variant={selected ? "default" : "outline"}
                          >
                            {filter === "all" ? "All" : "Low stock"}
                          </Button>
                        );
                      })}
                    </div>

                    <Button
                      aria-pressed={showArchived}
                      className={`h-11 rounded-full px-5 ${
                        showArchived
                          ? "bg-status-healthy-bg text-status-healthy hover:bg-status-healthy/10"
                          : "border border-border-soft bg-card text-mainBlack hover:bg-surface-subtle"
                      }`}
                      onClick={toggleArchived}
                      type="button"
                      variant={showArchived ? "default" : "outline"}
                    >
                      {showArchived ? "Viewing archived" : "Show archived"}
                    </Button>
                  </div>

                  {productsListQuery.isPending ? (
                    <ProductPageSkeleton variant="table" />
                  ) : productsListQuery.isError ? (
                    <p
                      className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
                      role="alert"
                    >
                      Could not load the product list. Please try again.
                    </p>
                  ) : (
                    <DataTable
                      columns={productColumns}
                      data={listedProducts}
                      totalRows={pagination?.total ?? 0}
                      page={page}
                      pageSize={pageSize}
                      onPageChange={setPage}
                      onPageSizeChange={(nextPageSize) => {
                        setPageSize(nextPageSize);
                        setPage(1);
                      }}
                      getRowId={(product) => product._id}
                      getRowHref={(product) =>
                        `/dashboard/products/${encodeURIComponent(product._id)}/${encodeURIComponent(product.name.split(" ").join("-").toLowerCase())}`
                      }
                      getRowLabel={(product) => product.name}
                      renderMobileCard={renderMobileProduct}
                      emptyMessage="No products match these filters."
                    />
                  )}
                </section>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
