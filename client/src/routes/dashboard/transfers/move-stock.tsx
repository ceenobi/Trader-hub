import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  MapPin,
  Minus,
  Plus,
  TruckElectric,
} from "lucide-react";
import { toast } from "sonner";
import { useNavigate, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import ActionBtn from "@/components/ui/actionBtn";
import { ButtonLink } from "@/components/ui/button-link";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProducts } from "@/features/products/api";
import { useCreateTransfer } from "@/features/transfers/api";
import { api } from "@/lib/api";
import { formatKobo } from "@/lib/utils";
import type { ProductStockCondition, StoreListResponse } from "@/types";

const FORM_ID = "move-stock-form";
const SELECT_CLASSES = "py-5 w-full rounded-xl border-border-soft bg-card";

export default function MoveStock() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const productsQuery = useProducts({ limit: 100 });
  const storesQuery = useQuery({
    queryKey: ["tenant-stores"],
    queryFn: () => api.get<StoreListResponse["body"]>("/stores"),
  });
  const createTransfer = useCreateTransfer();

  const products = useMemo(
    () => productsQuery.data?.body.items ?? [],
    [productsQuery.data],
  );
  const stores = storesQuery.data?.body ?? [];

  const [productId, setProductId] = useState(
    searchParams.get("productId") ?? "",
  );
  const [variantKey, setVariantKey] = useState("");
  const [fromStoreId, setFromStoreId] = useState(
    searchParams.get("fromStoreId") ?? "",
  );
  const [toStoreId, setToStoreId] = useState(
    () => searchParams.get("toStoreId") ?? "",
  );
  const [quantity, setQuantity] = useState(
    () => searchParams.get("quantity") ?? "1",
  );
  const [condition, setCondition] = useState<ProductStockCondition>("new");

  // Start from the owner's default location, but never pick the destination as
  // the source (e.g. when arriving from that location's "Move stock" link).
  // Derived rather than stored in state so a late store-list load needs no effect.
  const defaultStoreId =
    (
      stores.find((store) => store.isDefault && store._id !== toStoreId) ??
      stores.find((store) => store._id !== toStoreId) ??
      stores[0]
    )?._id ?? "";
  const effectiveFromStoreId = fromStoreId || defaultStoreId;

  const selectedProduct = useMemo(
    () => products.find((product) => product._id === productId),
    [productId, products],
  );
  const selectedVariant = selectedProduct?.variants.find(
    (variant) => variant.key === (variantKey || selectedProduct.variants[0]?.key),
  );
  const sourceStock =
    selectedVariant?.stockByLocation
      .filter(
        (row) =>
          row.storeId === effectiveFromStoreId &&
          (row.condition ?? "new") === condition,
      )
      .reduce((total, row) => total + row.quantity, 0) ?? 0;
  const sourceName =
    stores.find((store) => store._id === effectiveFromStoreId)?.store.location ??
    "the source";
  const destinationName =
    stores.find((store) => store._id === toStoreId)?.store.location ??
    "the destination";
  const variantLabel = (() => {
    const variant = selectedProduct?.variants.find(
      (item) => item.key === variantKey,
    );
    return variant
      ? Object.values(variant.options).join(" / ") || variant.key
      : "All variants";
  })();

  const swapLocations = () => {
    setFromStoreId(toStoreId);
    setToStoreId(effectiveFromStoreId);
  };

  const changeQuantity = (delta: number) => {
    setQuantity((current) =>
      String(Math.max(1, Math.floor(Number(current) || 1) + delta)),
    );
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !productId ||
      !effectiveFromStoreId ||
      !toStoreId ||
      effectiveFromStoreId === toStoreId
    ) {
      toast.error("Choose a product and two different locations.");
      return;
    }
    createTransfer.mutate(
      {
        productId,
        ...(variantKey && { variantKey }),
        fromStoreId: effectiveFromStoreId,
        toStoreId,
        quantity: Number(quantity),
        condition,
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          navigate("/dashboard/transfers");
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  const busy = createTransfer.isPending;

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex items-center gap-4">
        <ButtonLink
          aria-label="Back to transfers"
          className="flex size-11 shrink-0 items-center justify-center rounded-full p-2"
          to="/dashboard/transfers"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
        </ButtonLink>
        <div className="min-w-0">
          <p className="text-body font-medium text-softGray">Inventory</p>
          <h1 className="truncate text-xl font-semibold text-mainBlack lg:text-2xl">
            Move stock
          </h1>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(18rem,0.9fr)]">
        <section className="space-y-6 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
          <div>
            <h2 className="font-semibold text-mainBlack">Request a transfer</h2>
            <p className="mt-1 text-body text-softGray">
              Stock leaves the source when marked on the way and appears at the
              destination once received.
            </p>
          </div>

          <form className="space-y-6" id={FORM_ID} onSubmit={submit}>
            <div className="grid gap-4 sm:grid-cols-1">
              <div>
                <Label className="mb-1.5" htmlFor="transfer-product">
                  Product
                </Label>
                <Select
                  onValueChange={(value) => {
                    setProductId(value ?? "");
                    setVariantKey("");
                  }}
                  value={productId || null}
                >
                  <SelectTrigger
                    className={SELECT_CLASSES}
                    id="transfer-product"
                  >
                    <SelectValue>
                      {selectedProduct?.name ?? "Choose a product"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {products.map((product) => (
                      <SelectItem key={product._id} value={product._id}>
                        {product.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedProduct?.hasVariants ? (
                <div>
                  <Label className="mb-1.5" htmlFor="transfer-variant">
                    Variant
                  </Label>
                  <Select
                    onValueChange={(value) =>
                      setVariantKey(value === "all" ? "" : (value ?? ""))
                    }
                    value={variantKey || "all"}
                  >
                    <SelectTrigger
                      className={SELECT_CLASSES}
                      id="transfer-variant"
                    >
                      <SelectValue>{variantLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All variants</SelectItem>
                      {selectedProduct.variants.map((variant) => (
                        <SelectItem key={variant.key} value={variant.key}>
                          {Object.values(variant.options).join(" / ") ||
                            variant.key}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="hidden sm:block" />
              )}
            </div>

            <div className="space-y-3 rounded-2xl border border-border-soft bg-surface-subtle p-4">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-end">
                <div>
                  <Label className="mb-1.5" htmlFor="transfer-from">
                    From
                  </Label>
                  <Select
                    onValueChange={(value) => setFromStoreId(value ?? "")}
                    value={effectiveFromStoreId || null}
                  >
                    <SelectTrigger
                      className={`${SELECT_CLASSES} bg-card`}
                      id="transfer-from"
                    >
                      <SelectValue>
                        {stores.find(
                          (store) => store._id === effectiveFromStoreId,
                        )?.store.location ?? "Source location"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {stores.map((store) => (
                        <SelectItem key={store._id} value={store._id}>
                          {store.store.location}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  aria-label="Swap source and destination"
                  className="mx-auto size-11 rounded-full sm:mb-0"
                  disabled={!toStoreId && !effectiveFromStoreId}
                  onClick={swapLocations}
                  type="button"
                  variant="outline"
                >
                  <ArrowLeftRight aria-hidden="true" className="size-4" />
                </Button>
                <div>
                  <Label className="mb-1.5" htmlFor="transfer-to">
                    To
                  </Label>
                  <Select
                    onValueChange={(value) => setToStoreId(value ?? "")}
                    value={toStoreId || null}
                  >
                    <SelectTrigger
                      className={`${SELECT_CLASSES} bg-card`}
                      id="transfer-to"
                    >
                      <SelectValue>
                        {toStoreId ? destinationName : "Destination location"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {stores
                        .filter((store) => store._id !== effectiveFromStoreId)
                        .map((store) => (
                          <SelectItem key={store._id} value={store._id}>
                            {store.store.location}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <p className="flex items-center gap-1.5 text-micro text-softGray">
                <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
                {selectedProduct
                  ? `${sourceStock.toLocaleString()} ${condition} unit${sourceStock === 1 ? "" : "s"} of ${selectedProduct.name} at ${sourceName}`
                  : "Choose a product to see what is available at the source"}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label className="mb-1.5" htmlFor="transfer-quantity">
                  Quantity
                </Label>
                <div className="flex h-11 items-center gap-1 rounded-xl border border-border-soft p-1">
                  <Button
                    aria-label="Reduce quantity"
                    className="size-9 rounded-lg"
                    disabled={Number(quantity) <= 1}
                    onClick={() => changeQuantity(-1)}
                    type="button"
                    variant="ghost"
                  >
                    <Minus aria-hidden="true" className="size-4" />
                  </Button>
                  <Input
                    className="h-9 min-w-0 flex-1 rounded-lg border-0 bg-transparent px-0 text-center text-body tabular-nums focus-visible:ring-2 focus-visible:ring-mainGreen/30"
                    id="transfer-quantity"
                    min="1"
                    onChange={(event) => setQuantity(event.currentTarget.value)}
                    step="1"
                    type="number"
                    value={quantity}
                  />
                  <Button
                    aria-label="Increase quantity"
                    className="size-9 rounded-lg"
                    onClick={() => changeQuantity(1)}
                    type="button"
                    variant="ghost"
                  >
                    <Plus aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              </div>

              <fieldset>
                <legend className="mb-1.5 text-body font-medium text-foreground">
                  Condition
                </legend>
                <div className="flex h-11 items-center gap-1 rounded-xl border border-border-soft p-1">
                  {(["new", "damaged"] as const).map((option) => (
                    <Button
                      aria-pressed={condition === option}
                      className={`h-full flex-1 rounded-lg capitalize ${
                        condition === option
                          ? "bg-primary text-primary-foreground hover:bg-primary/90"
                          : ""
                      }`}
                      key={option}
                      onClick={() => setCondition(option)}
                      type="button"
                      variant={condition === option ? "default" : "ghost"}
                    >
                      {option}
                    </Button>
                  ))}
                </div>
              </fieldset>
            </div>

            <ActionBtn
              className="h-12 w-full rounded-full bg-primary text-base text-primary-foreground hover:bg-primary/90 lg:hidden"
              loading={busy}
              text={
                <>
                  <TruckElectric aria-hidden="true" />
                  {busy ? "Requesting…" : "Request transfer"}
                </>
              }
              type="submit"
            />
          </form>
        </section>

        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <section className="rounded-2xl bg-brand-forest p-5 text-white sm:p-6">
            <h2 className="font-semibold">Transfer summary</h2>
            <dl className="mt-4 space-y-3 text-body">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-white/65">Product</dt>
                <dd className="max-w-[60%] truncate text-right font-medium">
                  {selectedProduct?.name ?? "Not selected"}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-white/65">Route</dt>
                <dd className="flex max-w-[65%] items-center justify-end gap-1.5 text-right font-medium">
                  <span className="truncate">
                    {fromStoreId || effectiveFromStoreId ? sourceName : "From"}
                  </span>
                  <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="truncate">
                    {toStoreId ? destinationName : "To"}
                  </span>
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-white/65">Quantity</dt>
                <dd className="font-medium tabular-nums">
                  {Number(quantity) || 0} · {condition}
                </dd>
              </div>
              {selectedProduct && (
                <div className="flex items-start justify-between gap-3 border-t border-white/15 pt-3">
                  <dt className="text-white/65">Unit price</dt>
                  <dd className="font-medium">
                    {formatKobo(
                      selectedVariant?.prices.retailPriceKobo ??
                        selectedProduct.prices.retailPriceKobo,
                    )}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          <ActionBtn
            className="hidden h-12 w-full rounded-full bg-primary text-base text-primary-foreground hover:bg-primary/90 lg:flex"
            form={FORM_ID}
            loading={busy}
            text={
              <>
                <TruckElectric aria-hidden="true" />
                {busy ? "Requesting…" : "Request transfer"}
              </>
            }
            type="submit"
          />
        </aside>
      </div>
    </div>
  );
}
