import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRightLeft,
  ImagePlus,
  MapPin,
  Package,
  Share2,
  SlidersHorizontal,
  Star,
  ClipboardCheck,
} from "lucide-react";
import { usePageSeo } from "@/components/provider/seo-context";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import DataTable, {
  type DataTableColumn,
} from "@/components/ui/data-table";
import AdjustStockDialog from "@/features/locations/adjust-stock-dialog";
import LocationActivityLog from "@/features/locations/location-activity";
import LocationPerformance from "@/features/locations/location-performance";
import { runOutLabel } from "@/lib/run-out";
import StocktakeDialog from "@/features/locations/stocktake-dialog";
import { getProductsForStoreQuery } from "@/features/products/api";
import ProductPageSkeleton from "@/features/products/product-page-skeleton";
import { useSetDefaultStore, useStores, useLocationPerformance } from "@/features/stores/api";
import { useTransfers } from "@/features/transfers/api";
import { getSessionQuery } from "@/middlewares/auth";
import { formatKobo } from "@/lib/utils";
import { STOCK_TONE_CLASSES } from "@/lib/status";
import type {
  LocationPerformanceProduct,
  ProductListItem,
  ProductLocationStockWithStatus,
  StoreSummary,
} from "@/types";
import { useParams } from "react-router";
import { toast } from "sonner";

const isNewStock = (stock: ProductLocationStockWithStatus) =>
  (stock.condition ?? "new") === "new";

const getLocationStock = (product: ProductListItem, storeId: string) =>
  product.stockByLocation.find(
    (stock) => stock.storeId === storeId && isNewStock(stock),
  );

const getAvailableQuantity = (product: ProductListItem, storeId: string) =>
  getLocationStock(product, storeId)?.quantity ?? 0;

const getLocationStockValue = (
  product: ProductListItem,
  storeId: string,
): number => {
  if (!product.hasVariants) {
    return (
      getAvailableQuantity(product, storeId) * product.prices.retailPriceKobo
    );
  }

  return product.variants.reduce((total, variant) => {
    const quantity = variant.stockByLocation
      .filter((stock) => stock.storeId === storeId && isNewStock(stock))
      .reduce((sum, stock) => sum + stock.quantity, 0);
    return total + quantity * variant.prices.retailPriceKobo;
  }, 0);
};

const getProductPath = (product: ProductListItem) =>
  `/dashboard/products/${encodeURIComponent(product._id)}/${encodeURIComponent(product.name.split(" ").join("-").toLowerCase())}`;

function StockStatus({
  stock,
}: {
  stock: ProductLocationStockWithStatus | undefined;
}) {
  const status = stock?.status ?? "out";
  const classes = STOCK_TONE_CLASSES[status];
  const label =
    status === "healthy"
      ? "Healthy"
      : status === "low"
        ? "Low stock"
        : "Out of stock";

  return (
    <span
      className={`inline-flex min-h-8 items-center rounded-full px-3 py-1 text-micro font-medium ${classes}`}
    >
      {label}
    </span>
  );
}

function ProductStockCard({
  product,
  storeId,
  runOut,
}: {
  product: ProductListItem;
  storeId: string;
  runOut?: LocationPerformanceProduct;
}) {
  const stock = getLocationStock(product, storeId);
  const damaged = stock?.damagedQuantity ?? 0;
  const quantity = getAvailableQuantity(product, storeId);

  return (
    <div className="w-full rounded-2xl border border-border-soft bg-card p-4 text-left">
      <div className="flex w-full min-w-0 items-center gap-3">
        {product.images[0] ? (
          <img
            alt=""
            className="size-12 shrink-0 rounded-xl border border-border-soft object-cover"
            src={product.images[0].url}
          />
        ) : (
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-surface-subtle text-softGray">
            <ImagePlus aria-hidden="true" className="size-5" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-mainBlack">
            {product.name}
          </span>
          <span className="block text-micro capitalize text-softGray">
            per {product.sellingUnit}
            {product.hasVariants
              ? ` · ${product.variants.length} variants`
              : ""}
          </span>
          {damaged > 0 && (
            <span className="mt-1 block text-micro text-status-low">
              {damaged} damaged
            </span>
          )}
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-semibold text-mainBlack">
            {quantity.toLocaleString()}
          </span>
          <span className="text-micro text-softGray">in stock</span>
        </span>
      </div>
      <div className="mt-4 flex w-full flex-wrap items-center justify-between gap-2 border-t border-border-soft pt-3">
        <StockStatus stock={stock} />
        <span className="text-micro text-softGray">{runOutLabel(runOut)}</span>
      </div>
    </div>
  );
}

export default function ViewLocation() {
  const { locationId = "" } = useParams();
  const storesQuery = useStores();
  const sessionQuery = useQuery(getSessionQuery());
  const setDefaultStore = useSetDefaultStore();
  const productsQuery = useQuery(getProductsForStoreQuery(locationId));
  const transfersQuery = useTransfers();
  const performanceQuery = useLocationPerformance(locationId);
  const location = storesQuery.data?.body.find(
    (store) => store._id === locationId,
  );
  const tenantRole = sessionQuery.data?.tenantRole;
  const isOwner = tenantRole === "owner";
  const canEditProducts = tenantRole === "owner" || tenantRole === "manager";
  const [showAdjust, setShowAdjust] = useState(false);
  const [showCount, setShowCount] = useState(false);
  const [onlyAttention, setOnlyAttention] = useState(false);
  const products = useMemo(
    () => productsQuery.data ?? [],
    [productsQuery.data],
  );
  const transfers = useMemo(
    () => transfersQuery.data?.body ?? [],
    [transfersQuery.data],
  );
  const performanceByProduct = useMemo(
    () =>
      new Map(
        (performanceQuery.data?.body.products ?? []).map((row) => [
          row.productId,
          row,
        ]),
      ),
    [performanceQuery.data],
  );

  const productColumns = useMemo<DataTableColumn<ProductListItem>[]>(
    () => [
      {
        id: "product",
        header: "Product",
        cell: ({ row }) => <ProductIdentity product={row.original} />,
      },
      {
        id: "bin",
        header: "Shelf / bin",
        cell: ({ row }) => {
          const product = row.original;
          const stock = getLocationStock(product, locationId);
          const bins = product.hasVariants
            ? [
                ...new Set(
                  product.variants.flatMap((variant) =>
                    variant.stockByLocation
                      .filter(
                        (entry) =>
                          entry.storeId === locationId && entry.binLocation,
                      )
                      .map((entry) => entry.binLocation as string),
                  ),
                ),
              ]
            : stock?.binLocation
              ? [stock.binLocation]
              : [];
          return (
            <span className="text-body text-softGray">
              {bins.length > 0 ? bins.join(", ") : "—"}
            </span>
          );
        },
      },
      {
        id: "available",
        header: () => <span className="block text-right">Available</span>,
        cell: ({ row }) => {
          const product = row.original;
          return (
            <span className="block text-right font-semibold text-mainBlack">
              {getAvailableQuantity(product, locationId).toLocaleString()}{" "}
              <span className="text-micro font-normal capitalize text-softGray">
                {product.sellingUnit}
              </span>
            </span>
          );
        },
      },
      {
        id: "runOut",
        header: "Run-out estimate",
        cell: ({ row }) => (
          <span className="text-body text-softGray">
            {runOutLabel(performanceByProduct.get(row.original._id))}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => (
          <StockStatus stock={getLocationStock(row.original, locationId)} />
        ),
      },
    ],
    [locationId, performanceByProduct],
  );

  const metrics = useMemo(() => {
    const stockValue = products.reduce(
      (total, product) => total + getLocationStockValue(product, locationId),
      0,
    );
    const lowStockCount = products.filter((product) => {
      const status = getLocationStock(product, locationId)?.status;
      return status === "low" || status === "out";
    }).length;
    const totalUnits = products.reduce(
      (total, product) => total + getAvailableQuantity(product, locationId),
      0,
    );
    return { stockValue, lowStockCount, totalUnits };
  }, [locationId, products]);

  const attentionProducts = useMemo(
    () =>
      products.filter((product) => {
        const status = getLocationStock(product, locationId)?.status;
        return status === "low" || status === "out";
      }),
    [locationId, products],
  );
  const visibleProducts = onlyAttention ? attentionProducts : products;

  const productsById = useMemo(
    () => new Map(products.map((product) => [product._id, product])),
    [products],
  );

  const incomingTransfers = transfers.filter(
    (transfer) =>
      transfer.toStoreId === locationId && transfer.status === "in_transit",
  );
  const storesById = useMemo(
    () =>
      new Map(
        (storesQuery.data?.body ?? []).map((store) => [store._id, store]),
      ),
    [storesQuery.data],
  );

  const isReady =
    !storesQuery.isPending &&
    !productsQuery.isPending &&
    !transfersQuery.isPending;

  usePageSeo(
    location && isReady
      ? {
          title: location.store.location,
          description: `${location.store.shop === "warehouse" ? "Warehouse" : "Shop"} in ${location.store.landmark} · ${products.length} ${products.length === 1 ? "product" : "products"} · ${metrics.totalUnits.toLocaleString()} units in stock · ${formatKobo(metrics.stockValue)} stock value.`,
        }
      : null,
  );

  if (
    storesQuery.isPending ||
    productsQuery.isPending ||
    transfersQuery.isPending
  ) {
    return <ProductPageSkeleton variant="detail" />;
  }

  if (storesQuery.isError || productsQuery.isError || transfersQuery.isError) {
    return (
      <section
        className="container mx-auto rounded-2xl border border-status-out/30 bg-status-out-bg p-6 text-body text-status-out"
        role="alert"
      >
        We couldn’t load this location. Please try again.
      </section>
    );
  }

  if (!location) {
    return (
      <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-6">
        <h1 className="text-lg font-semibold text-mainBlack">
          Location not found
        </h1>
        <p className="text-body text-softGray">
          This location may have been removed or may no longer be available.
        </p>
        <ButtonLink
          className="h-11 w-fit rounded-full"
          to="/dashboard/locations"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
          Back to locations
        </ButtonLink>
      </section>
    );
  }

  const directionsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    [location.store.landmark, location.address].filter(Boolean).join(", "),
  )}`;
  const shareUrl = `https://wa.me/?text=${encodeURIComponent(
    `${location.store.location} (${location.store.shop === "warehouse" ? "Warehouse" : "Shop"}): ${products.length} products · ${metrics.totalUnits} units · ${formatKobo(metrics.stockValue)} stock value · ${metrics.lowStockCount} need attention.`,
  )}`;

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <LocationHeader
        canSetDefault={isOwner}
        directionsUrl={directionsUrl}
        isSettingDefault={setDefaultStore.isPending}
        location={location}
        onAdjust={() => setShowAdjust(true)}
        onCount={() => setShowCount(true)}
        shareUrl={shareUrl}
        onSetDefault={() =>
          setDefaultStore.mutate(location._id, {
            onSuccess: (response) => {
              toast.success(response.message);
            },
            onError: (error) => toast.error(error.message),
          })
        }
      />
      <LocationOverview
        location={location}
        lowStockCount={metrics.lowStockCount}
        productCount={products.length}
        stockValue={metrics.stockValue}
        totalUnits={metrics.totalUnits}
      />

      <LocationPerformance storeId={location._id} />

      {incomingTransfers.length > 0 && (
        <section className="flex flex-col gap-4 rounded-2xl border border-status-low/25 bg-amberLight p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-status-low-bg text-status-low">
              <ArrowDownToLine aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-mainBlack">
                {incomingTransfers[0].quantity.toLocaleString()}{" "}
                {productsById
                  .get(incomingTransfers[0].productId)
                  ?.sellingUnit.toLowerCase() ?? "units"}
                {incomingTransfers[0].quantity === 1 ? "" : "s"} on the way
              </p>
              <p className="mt-1 text-body text-softGray">
                {productsById.get(incomingTransfers[0].productId)?.name ??
                  "Stock transfer"}{" "}
                from{" "}
                {storesById.get(incomingTransfers[0].fromStoreId)?.store
                  .location ?? "another location"}
                {incomingTransfers.length > 1 &&
                  ` · ${incomingTransfers.length - 1} more transfer${incomingTransfers.length === 2 ? "" : "s"}`}
              </p>
            </div>
          </div>
          <ButtonLink
            className="h-11 shrink-0 rounded-full border-status-low/30 bg-card"
            to="/dashboard/transfers"
            variant="outline"
          >
            Review transfers
          </ButtonLink>
        </section>
      )}

      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-mainBlack">
              Stock at this location
            </h2>
            <p className="mt-1 text-body text-softGray">
              {products.length} {products.length === 1 ? "product" : "products"}{" "}
              · select a product to view its details
            </p>
          </div>
          {(attentionProducts.length > 0 || onlyAttention) && (
            <Button
              aria-pressed={onlyAttention}
              className="h-11 w-fit rounded-full"
              onClick={() => setOnlyAttention((current) => !current)}
              type="button"
              variant={onlyAttention ? "default" : "outline"}
            >
              {onlyAttention
                ? "Showing needs attention"
                : `Needs attention (${attentionProducts.length})`}
            </Button>
          )}
        </div>

        {products.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-softGray/40 bg-surface-subtle px-5 py-10 text-center">
            <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-brand-soft text-mainGreen">
              <Package aria-hidden="true" className="size-6" />
            </span>
            <h3 className="mt-4 font-semibold text-mainBlack">
              No products at this location yet
            </h3>
            <p className="mt-1 text-body text-softGray">
              Add products and assign their opening stock to this location.
            </p>
            {canEditProducts && (
              <ButtonLink
                className="mt-5 h-11 rounded-full"
                to="/dashboard/products/add"
                variant="outline"
              >
                Add a product
              </ButtonLink>
            )}
          </div>
        ) : (
          <DataTable
            columns={productColumns}
            data={visibleProducts}
            getRowHref={getProductPath}
            getRowId={(product) => product._id}
            getRowLabel={(product) => product.name}
            renderMobileCard={(product) => (
              <ProductStockCard
                product={product}
                runOut={performanceByProduct.get(product._id)}
                storeId={locationId}
              />
            )}
          />
        )}
      </section>

      <LocationActivityLog storeId={locationId} />

      <AdjustStockDialog
        isOpen={showAdjust}
        onOpenChange={setShowAdjust}
        products={products}
        storeId={locationId}
      />
      <StocktakeDialog
        isOpen={showCount}
        onOpenChange={setShowCount}
        products={products}
        storeId={locationId}
      />
    </div>
  );
}

function LocationHeader({
  location,
  canSetDefault,
  isSettingDefault,
  directionsUrl,
  shareUrl,
  onSetDefault,
  onAdjust,
  onCount,
}: {
  location: StoreSummary;
  canSetDefault: boolean;
  isSettingDefault: boolean;
  directionsUrl: string;
  shareUrl: string;
  onSetDefault: () => void;
  onAdjust: () => void;
  onCount: () => void;
}) {
  return (
    <header className="flex flex-col gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <ButtonLink
          aria-label="Back to locations"
          className="flex size-11 shrink-0 items-center justify-center rounded-full p-2"
          to="/dashboard/locations"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
        </ButtonLink>
        <div className="min-w-0">
          <p className="text-body font-medium text-softGray">Location</p>
          <h1 className="flex items-center gap-2 truncate text-xl font-semibold text-mainBlack lg:text-2xl">
            {location.store.location}
            {location.isDefault && (
              <span className="rounded-full bg-brand-soft px-3 py-1 text-micro font-semibold text-status-healthy">
                Main
              </span>
            )}
          </h1>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {canSetDefault && !location.isDefault && (
          <Button
            className="h-11 rounded-full border-border-soft bg-card text-mainGreen hover:bg-surface-subtle"
            disabled={isSettingDefault}
            onClick={onSetDefault}
            type="button"
            variant="outline"
          >
            <Star aria-hidden="true" />
            {isSettingDefault ? "Setting…" : "Set as default"}
          </Button>
        )}
        <Button
          className="h-11 rounded-full border-border-soft bg-card text-mainBlack hover:bg-surface-subtle"
          onClick={onAdjust}
          type="button"
          variant="outline"
        >
          <SlidersHorizontal aria-hidden="true" />
          Adjust
        </Button>
        <Button
          className="h-11 rounded-full border-border-soft bg-card text-mainBlack hover:bg-surface-subtle"
          onClick={onCount}
          type="button"
          variant="outline"
        >
          <ClipboardCheck aria-hidden="true" />
          Count
        </Button>
        <ButtonLink
          className="h-11 rounded-full border-status-low/30 bg-card text-status-low hover:bg-status-low-bg"
          to={`/dashboard/transfers/move-stock?toStoreId=${encodeURIComponent(location._id)}`}
          variant="outline"
        >
          <ArrowRightLeft aria-hidden="true" />
          Move stock
        </ButtonLink>
        <ButtonLink
          className="h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
          to={`/dashboard/products?storeId=${encodeURIComponent(location._id)}`}
        >
          <ArrowDownToLine aria-hidden="true" />
          Add stock
        </ButtonLink>
        <Button
          aria-label="Open this location in Maps"
          className="h-11 rounded-full"
          nativeButton={false}
          render={
            <a href={directionsUrl} rel="noreferrer" target="_blank" />
          }
          variant="outline"
        >
          <MapPin aria-hidden="true" />
          Directions
        </Button>
        <Button
          aria-label="Share this location summary on WhatsApp"
          className="h-11 rounded-full"
          nativeButton={false}
          render={<a href={shareUrl} rel="noreferrer" target="_blank" />}
          variant="outline"
        >
          <Share2 aria-hidden="true" />
          Share
        </Button>
      </div>
    </header>
  );
}

function LocationOverview({
  location,
  productCount,
  totalUnits,
  stockValue,
  lowStockCount,
}: {
  location: StoreSummary;
  productCount: number;
  totalUnits: number;
  stockValue: number;
  lowStockCount: number;
}) {
  return (
    <section className="relative overflow-hidden rounded-2xl bg-brand-forest p-5 text-white sm:p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-20 size-64 rounded-full border border-white/10"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-2 -top-12 size-48 rounded-full border border-white/10"
      />
      <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.6fr)] lg:items-center">
        <div className="min-w-0">
          <span className="inline-flex min-h-7 items-center rounded-full bg-brand-soft px-3 py-1 text-micro font-semibold text-status-healthy">
            {location.store.shop === "warehouse" ? "Warehouse" : "Shop"}
          </span>
          <p className="mt-3 flex items-start gap-2 text-body text-white/85">
            <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{location.store.landmark}</span>
          </p>
          <p className="mt-1 text-micro text-white/65">
            Low-stock alert at {location.lowStockThreshold ?? 10} units · restock
            takes {location.leadTimeDays ?? 7} day
            {(location.leadTimeDays ?? 7) === 1 ? "" : "s"}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3 border-t border-white/15 pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <div className="min-w-0">
            <p className="truncate text-2xl font-semibold sm:text-3xl">
              {productCount.toLocaleString()}
            </p>
            <p className="mt-1 text-micro text-white/70">
              {productCount === 1 ? "product" : "products"}
            </p>
            <p className="mt-2 text-micro text-white/55">
              {totalUnits.toLocaleString()} units
            </p>
          </div>
          <div className="min-w-0">
            <p className="truncate text-xl font-semibold sm:text-2xl">
              {formatKobo(stockValue)}
            </p>
            <p className="mt-1 text-micro text-white/70">Stock value</p>
            <p className="mt-2 text-micro text-white/55">At retail price</p>
          </div>
          <div className="min-w-0">
            <p className="text-2xl font-semibold sm:text-3xl">
              {lowStockCount.toLocaleString()}
            </p>
            <p className="mt-1 text-micro text-white/70">Running low</p>
            <p className="mt-2 text-micro text-white/55">
              Low or out of stock
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function ProductIdentity({ product }: { product: ProductListItem }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {product.images[0] ? (
        <img
          alt=""
          className="size-11 shrink-0 rounded-xl border border-border-soft object-cover"
          src={product.images[0].url}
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
        <span className="block text-micro capitalize text-softGray">
          per {product.sellingUnit}
          {product.hasVariants ? ` · ${product.variants.length} variants` : ""}
        </span>
      </span>
    </div>
  );
}
