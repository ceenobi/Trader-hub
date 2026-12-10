import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  BarChart3,
  Building2,
  ChevronLeft,
  Pencil,
  Plus,
  Tag,
  Truck,
} from "lucide-react";
import { toast } from "sonner";
import { useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { usePageSeo } from "@/components/provider/seo-context";
import Modal from "@/components/ui/modal";
import { useDeleteProduct, useProduct } from "@/features/products/api";
import ProductPageSkeleton from "@/features/products/product-page-skeleton";
import { api } from "@/lib/api";
import { formatKobo } from "@/lib/utils";
import {
  STOCK_STATUS_LABELS,
  STOCK_TONE_BAR,
  STOCK_TONE_CLASSES,
  STOCK_TONE_PANEL,
  STOCK_TONE_TEXT,
} from "@/lib/status";
import type { StoreListResponse } from "@/types";

const formatQuantity = (quantity: number) =>
  new Intl.NumberFormat("en-NG").format(quantity);

export default function ViewProduct() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const productQuery = useProduct(id);
  const deleteProduct = useDeleteProduct();
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const storesQuery = useQuery({
    queryKey: ["tenant-stores"],
    queryFn: () => api.get<StoreListResponse["body"]>("/stores"),
  });

  const product = productQuery.data?.body;
  usePageSeo(
    product
      ? {
          title: product.name,
          description: `${product.category} · ${formatKobo(product.prices.retailPriceKobo)} per ${product.sellingUnit}${product.hasVariants ? ` · ${product.variants.length} variants` : ""} · ${product.quantityInStock.toLocaleString()} in stock across your locations.`,
        }
      : null,
  );

  if (!id) {
    return (
      <p
        className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
        role="alert"
      >
        A product ID is required to view this page.
      </p>
    );
  }

  if (productQuery.isPending) {
    return <ProductPageSkeleton variant="detail" />;
  }

  if (productQuery.isError || !product) {
    return (
      <div className="space-y-4">
        <ButtonLink
          aria-label="Back to products"
          className="flex size-11 items-center justify-center rounded-full p-2 text-mainBlack hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
          to="/dashboard/products"
          variant="outline"
        >
          <ChevronLeft aria-hidden="true" />
        </ButtonLink>
        <p
          className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
          role="alert"
        >
          Could not load this product. It may have been removed, or you may no
          longer have access to it.
        </p>
      </div>
    );
  }

  const locations = new Map(
    (storesQuery.data?.body ?? []).map((store) => [
      store._id,
      store.store.location,
    ]),
  );
  const stockByLocation = product.stockByLocation;
  const totalLocationStock = stockByLocation.reduce(
    (total, stock) => total + stock.quantity,
    0,
  );
  const totalDamaged = stockByLocation.reduce(
    (total, stock) => total + (stock.damagedQuantity ?? 0),
    0,
  );

  const confirmArchive = () => {
    deleteProduct.mutate(
      { productId: product._id },
      {
        onSuccess: (response) => {
          setIsArchiveOpen(false);
          toast.success(response.message);
          navigate("/dashboard/products");
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  const priceProfiles = [
    {
      label: "Retail",
      price: product.prices.retailPriceKobo,
      className: "bg-surface-subtle text-mainBlack",
    },
    {
      label: "Semi-wholesale",
      price: product.prices.semiWholesalePriceKobo,
      className: "bg-brand-soft text-status-healthy",
    },
    {
      label: "Bulk importer",
      price: product.prices.bulkImporterPriceKobo,
      className: "bg-surface-warm text-warm-ink",
    },
  ];

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <ButtonLink
            aria-label="Back to products"
            className="flex size-11 shrink-0 items-center justify-center rounded-full p-2 text-mainBlack hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
            to="/dashboard/products"
            variant="outline"
          >
            <ChevronLeft aria-hidden="true" />
          </ButtonLink>
          <div className="min-w-0">
            <ButtonLink
              className="h-auto p-0 text-sm font-medium text-softGray hover:text-mainGreen"
              to="/dashboard/products"
              variant="link"
            >
              Products
            </ButtonLink>
            <h1 className="truncate text-xl font-semibold text-mainBlack lg:text-2xl">
              {product.name}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 sm:justify-end">
          <ButtonLink
            className="h-11 flex-1 rounded-full px-4 sm:flex-none"
            variant="outline"
            to={`/dashboard/products/${encodeURIComponent(product._id)}/edit`}
          >
            <Pencil aria-hidden="true" />
            Edit
          </ButtonLink>
          <ButtonLink
            className="h-11 flex-1 rounded-full bg-mainGreen px-4 text-white hover:bg-mainGreen/90 sm:flex-none"
            type="button"
            to={`/dashboard/products/add`}
          >
            <Plus aria-hidden="true" />
            Add stock
          </ButtonLink>
          <Button
            className="h-11 flex-1 rounded-full px-4 text-status-out sm:flex-none"
            disabled={deleteProduct.isPending}
            onClick={() => setIsArchiveOpen(true)}
            type="button"
            variant="outline"
          >
            <Archive aria-hidden="true" />
            Archive
          </Button>
        </div>
      </header>

      {product.hasVariants && product.variants.length > 0 && (
        <section
          aria-labelledby="product-variants-title"
          className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6"
        >
          <div>
            <h2
              className="font-semibold text-mainBlack"
              id="product-variants-title"
            >
              Variants
            </h2>
            <p className="mt-1 text-sm text-softGray">
              {product.variants.length} options for this product.
            </p>
          </div>

          {product.variantAxes.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {product.variantAxes.map((axis) => (
                <span
                  className="rounded-full bg-brand-soft px-3 py-1 text-xs font-medium text-mainBlack"
                  key={axis.name}
                >
                  {axis.name}: {axis.values.join(", ")}
                </span>
              ))}
            </div>
          )}

          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {product.variants.map((variant) => {
              const newQuantity = variant.stockByLocation.reduce(
                (total, stock) => total + stock.quantity,
                0,
              );
              const damagedQuantity = variant.stockByLocation.reduce(
                (total, stock) => total + (stock.damagedQuantity ?? 0),
                0,
              );

              return (
                <li
                  className="space-y-3 rounded-2xl border border-border-soft p-3"
                  key={variant.key}
                >
                  <div className="flex items-start gap-3">
                    {variant.images[0] && (
                      <img
                        alt=""
                        className="size-12 shrink-0 rounded-xl border object-cover"
                        src={
                          variant.images[0].thumbnailUrl ??
                          variant.images[0].url
                        }
                      />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-mainBlack">
                        {Object.values(variant.options).join(" / ") ||
                          variant.key}
                      </p>
                      {variant.sku && (
                        <p className="truncate text-xs text-softGray">
                          SKU {variant.sku}
                        </p>
                      )}
                      <p className="mt-1 text-sm font-medium text-mainBlack">
                        {formatKobo(variant.prices.retailPriceKobo)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`rounded-full px-2 py-1 font-medium ${STOCK_TONE_CLASSES[variant.stockStatus]}`}
                    >
                      {STOCK_STATUS_LABELS[variant.stockStatus]}
                    </span>
                    <span className="text-softGray">
                      {formatQuantity(newQuantity)} new
                    </span>
                    {damagedQuantity > 0 && (
                      <span className="font-medium text-status-low">
                        {formatQuantity(damagedQuantity)} damaged
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <main className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <section
            aria-label={`${product.name} product photo`}
            className="relative isolate aspect-2/1 overflow-hidden rounded-3xl border border-border-soft bg-surface-subtle sm:aspect-[2.4/1] lg:aspect-[2.9/1]"
          >
            {product.images[0] ? (
              <img
                alt={product.name}
                className="size-full object-cover"
                src={product.images[0].url}
                srcSet={product.images[0].srcSet}
                sizes="(min-width: 1024px) 50vw, 100vw"
                decoding="async"
              />
            ) : (
              <div className="flex size-full flex-col items-center justify-center text-softGray">
                <Tag aria-hidden="true" className="size-9" />
                <span className="sr-only">No product photo available</span>
              </div>
            )}
            <div className="absolute bottom-4 left-4 max-w-[calc(100%-2rem)] truncate rounded-full border border-border-soft bg-white/95 px-3 py-2 text-xs font-medium text-mainBlack shadow-sm">
              {product.category} · sold by {product.sellingUnit}
              {product.hasVariants && ` · ${product.variants.length} variants`}
            </div>
          </section>

          <section
            aria-labelledby="product-prices-title"
            className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  className="font-semibold text-mainBlack"
                  id="product-prices-title"
                >
                  Prices
                </h2>
                <p className="mt-1 text-sm capitalize text-softGray">
                  per {product.sellingUnit}
                  {product.hasVariants && " · first variant"}
                </p>
              </div>
              <Button
                className="h-10 shrink-0 rounded-full px-3 text-xs text-mainGreen"
                onClick={() => toast.info("Price profiles are coming soon.")}
                type="button"
                variant="ghost"
              >
                Price profiles
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {priceProfiles.map((profile) => (
                <div
                  key={profile.label}
                  className={`min-h-20 rounded-2xl p-4 ${profile.className}`}
                >
                  <p className="text-xs font-medium opacity-75">
                    {profile.label}
                  </p>
                  <p className="mt-1 text-base font-semibold">
                    {formatKobo(profile.price)}
                  </p>
                </div>
              ))}
            </div>

            {product.priceBreaks.length > 0 && (
              <div className="space-y-2 border-t border-border-soft pt-3">
                <p className="text-xs font-medium text-softGray">
                  Quantity price breaks
                </p>
                <ul className="flex flex-wrap gap-2">
                  {product.priceBreaks.map((priceBreak) => (
                    <li
                      key={`${priceBreak.minimumQuantity}-${priceBreak.unitPriceKobo}`}
                      className="rounded-full bg-brand-soft px-3 py-2 text-xs font-medium text-status-healthy"
                    >
                      {formatQuantity(priceBreak.minimumQuantity)}+ at{" "}
                      {formatKobo(priceBreak.unitPriceKobo)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>

        <div className="space-y-4">
          <section
            aria-labelledby="stock-by-location-title"
            className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2
                  className="font-semibold text-mainBlack"
                  id="stock-by-location-title"
                >
                  Stock by location
                </h2>
                <p className="mt-1 text-sm text-softGray">
                  {formatQuantity(product.quantityInStock)} new
                  {product.quantityInStock === 1 ? "" : "s"}
                  {totalDamaged > 0 &&
                    ` · ${formatQuantity(totalDamaged)} damaged`}{" "}
                  in total
                </p>
              </div>
              <ButtonLink
                className="h-10 shrink-0 rounded-full px-3"
                to={`/dashboard/transfers/move-stock?productId=${encodeURIComponent(product._id)}`}
                variant="outline"
              >
                <Truck aria-hidden="true" />
                Move stock
              </ButtonLink>
            </div>

            {storesQuery.isError && (
              <p className="text-sm text-destructive" role="alert">
                Could not load location names. Stock quantities are still shown.
              </p>
            )}

            {stockByLocation.length === 0 ? (
              <p className="rounded-2xl bg-surface-subtle p-4 text-sm text-softGray">
                No stock is assigned to a location yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {stockByLocation.map((stock) => {
                  const locationName =
                    locations.get(stock.storeId) ??
                    (storesQuery.isPending
                      ? "Loading location…"
                      : "Location unavailable");
                  const statusClass = {
                    panel: STOCK_TONE_PANEL[stock.status],
                    bar: STOCK_TONE_BAR[stock.status],
                    text: STOCK_TONE_TEXT[stock.status],
                  };
                  const stockPercent =
                    totalLocationStock > 0
                      ? Math.round((stock.quantity / totalLocationStock) * 100)
                      : 0;
                  const statusLabel = STOCK_STATUS_LABELS[stock.status];

                  return (
                    <li
                      key={stock.storeId}
                      className={`space-y-2 rounded-2xl p-3 ${statusClass.panel}`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-mainBlack">
                          <Building2
                            aria-hidden="true"
                            className={`size-4 shrink-0 ${statusClass.text}`}
                          />
                          <span className="truncate">{locationName}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="text-sm font-semibold tabular-nums text-mainBlack">
                            {formatQuantity(stock.quantity)}
                          </span>
                          {(stock.damagedQuantity ?? 0) > 0 && (
                            <span className="rounded-full bg-status-low-bg px-2 py-0.5 text-xs font-medium text-status-low">
                              {formatQuantity(stock.damagedQuantity)} damaged
                            </span>
                          )}
                        </span>
                      </div>
                      <div
                        aria-label={`${locationName}: ${formatQuantity(stock.quantity)} new ${product.sellingUnit}${stock.damagedQuantity ? `, ${formatQuantity(stock.damagedQuantity)} damaged` : ""}, ${stockPercent}% of sellable stock across locations`}
                        aria-valuemax={100}
                        aria-valuemin={0}
                        aria-valuenow={stockPercent}
                        className="h-2.5 overflow-hidden rounded-full bg-border-soft"
                        role="progressbar"
                      >
                        <div
                          className={`h-full rounded-full ${statusClass.bar}`}
                          style={{ width: `${stockPercent}%` }}
                        />
                      </div>
                      <p className={`text-xs ${statusClass.text}`}>
                        {statusLabel}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section
            aria-labelledby="sold-this-week-title"
            className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6"
          >
            <div>
              <h2
                className="font-semibold text-mainBlack"
                id="sold-this-week-title"
              >
                Sold this week
              </h2>
              <p className="mt-1 text-sm text-softGray">
                Sales history isn’t available yet.
              </p>
            </div>
            <div className="flex min-h-36 flex-col items-center justify-center rounded-2xl bg-surface-subtle px-4 py-6 text-center">
              <BarChart3 aria-hidden="true" className="size-7 text-softGray" />
              <p className="mt-2 text-sm font-medium text-mainBlack">
                No sales data to display
              </p>
              <p className="mt-1 max-w-sm text-xs leading-5 text-softGray">
                Product sales will appear here when sales tracking is available.
              </p>
            </div>
          </section>
        </div>
      </main>

      <Modal
        description="The product will be hidden from your product list and reports. You can restore it from the Archived filter."
        isOpen={isArchiveOpen}
        setIsOpen={setIsArchiveOpen}
        title={`Archive ${product.name}?`}
      >
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          <Button
            disabled={deleteProduct.isPending}
            onClick={() => setIsArchiveOpen(false)}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="bg-status-out text-white hover:bg-status-out/90"
            disabled={deleteProduct.isPending}
            onClick={confirmArchive}
            type="button"
          >
            {deleteProduct.isPending ? "Archiving…" : "Archive product"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
