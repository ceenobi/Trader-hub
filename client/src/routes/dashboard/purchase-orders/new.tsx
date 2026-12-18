import { useEffect, useMemo } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { ArrowLeft, Info, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import ActionBtn from "@/components/ui/actionBtn";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { FormBox } from "@/components/ui/formbox";
import { useCreatePurchaseOrder } from "@/features/purchase-orders/api";
import { useProducts } from "@/features/products/api";
import { useDefaultStoreId } from "@/features/stores/api";
import { useSuppliers } from "@/features/suppliers/api";
import {
  nairaToKobo,
  resolvePurchaseUnitCostKobo,
  summarizePurchaseOrderLines,
} from "@/lib/purchase-order";
import { formatKobo } from "@/lib/utils";
import { purchaseOrderFormSchema } from "@/lib/validations";
import type { CreatePurchaseOrderRequest } from "@/types";

type PurchaseOrderFormData = z.infer<typeof purchaseOrderFormSchema>;

const koboToNairaInput = (kobo: number): string =>
  kobo > 0 ? String(kobo / 100) : "";

export default function NewPurchaseOrder() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const prefillProductId = searchParams.get("productId") ?? "";
  const prefillStoreId = searchParams.get("storeId") ?? "";
  const prefillSupplierId = searchParams.get("supplierId") ?? "";
  const prefillQuantity = searchParams.get("quantity") ?? "";
  const prefillUnitCost = searchParams.get("unitCost") ?? "";
  const suppliersQuery = useSuppliers({ status: "active", limit: 100 });
  const { storesQuery, defaultStoreId } = useDefaultStoreId();
  const productsQuery = useProducts({ limit: 100 });
  const createPurchaseOrder = useCreatePurchaseOrder();

  const suppliers = useMemo(
    () => suppliersQuery.data?.body.suppliers ?? [],
    [suppliersQuery.data],
  );
  const stores = useMemo(
    () => storesQuery.data?.body ?? [],
    [storesQuery.data],
  );
  const products = useMemo(
    () => productsQuery.data?.body.items ?? [],
    [productsQuery.data],
  );

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<PurchaseOrderFormData>({
    resolver: zodResolver(purchaseOrderFormSchema),
    mode: "onChange",
    defaultValues: {
      supplierId: prefillSupplierId,
      storeId: prefillStoreId,
      items: [
        {
          productId: prefillProductId,
          variantKey: "",
          quantity: prefillQuantity || "1",
          unitCost: prefillUnitCost,
        },
      ],
      expectedDate: "",
      note: "",
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  const items = useWatch({ control, name: "items" });
  const supplierId = useWatch({ control, name: "supplierId" });
  const storeId = useWatch({ control, name: "storeId" });
  const expectedDate = useWatch({ control, name: "expectedDate" });

  useEffect(() => {
    if (!storeId && defaultStoreId) {
      setValue("storeId", defaultStoreId, { shouldValidate: false });
    }
  }, [defaultStoreId, setValue, storeId]);

  const supplier = suppliers.find((entry) => entry._id === supplierId);
  const store = stores.find((entry) => entry._id === storeId);

  const preview = useMemo(() => {
    const lines = (items ?? []).map((item) => {
      const product = products.find((entry) => entry._id === item.productId);
      const quantity = Math.max(0, Math.floor(Number(item.quantity) || 0));
      const fallbackKobo = product
        ? resolvePurchaseUnitCostKobo(product, item.variantKey)
        : 0;
      const unitCostKobo =
        item.unitCost === "" ? fallbackKobo : nairaToKobo(item.unitCost);
      return { product, quantity, unitCostKobo, lineTotalKobo: unitCostKobo * quantity };
    });
    const totals = summarizePurchaseOrderLines(
      lines.map((line) => ({
        quantity: line.quantity,
        unitCostKobo: line.unitCostKobo,
      })),
    );
    return { lines, ...totals };
  }, [items, products]);

  const missingSetup = [
    suppliers.length === 0 ? "an active supplier" : null,
    stores.length === 0 ? "a location" : null,
    products.length === 0 ? "a product" : null,
  ].filter((value): value is string => Boolean(value));
  const setupPending =
    suppliersQuery.isPending || storesQuery.isPending || productsQuery.isPending;
  const setupFailed =
    suppliersQuery.isError || storesQuery.isError || productsQuery.isError;

  const submit = (values: PurchaseOrderFormData, status: "draft" | "ordered") => {
    const data: CreatePurchaseOrderRequest = {
      supplierId: values.supplierId,
      storeId: values.storeId,
      items: values.items.map((item) => ({
        productId: item.productId,
        ...(item.variantKey && { variantKey: item.variantKey }),
        quantity: Number(item.quantity),
        ...(item.unitCost !== "" && {
          unitCostKobo: nairaToKobo(item.unitCost),
        }),
      })),
      ...(values.expectedDate && {
        expectedAt: new Date(`${values.expectedDate}T12:00:00`).toISOString(),
      }),
      ...(values.note && { note: values.note }),
      status,
    };

    createPurchaseOrder.mutate(data, {
      onSuccess: (response) => {
        toast.success(response.message);
        navigate(
          `/dashboard/purchase-orders/${encodeURIComponent(response.body.purchaseOrder._id)}`,
        );
      },
      onError: (error) => toast.error(error.message),
    });
  };

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex items-center gap-4">
        <ButtonLink
          aria-label="Back to purchase orders"
          className="flex size-11 shrink-0 items-center justify-center rounded-full p-2"
          to="/dashboard/purchase-orders"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
        </ButtonLink>
        <div className="min-w-0">
          <h1 className="truncate font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
            New purchase order
          </h1>
        </div>
      </header>

      <form
        className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(18rem,0.9fr)]"
        id="new-purchase-order-form"
        noValidate
        onSubmit={handleSubmit((values) => submit(values, "draft"))}
      >
        <div className="space-y-5">
          {setupFailed && (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Some data could not load</AlertTitle>
              <AlertDescription>
                Refresh the page and try again before creating this order.
              </AlertDescription>
            </Alert>
          )}

          {!setupPending && missingSetup.length > 0 && (
            <Alert className="border-status-low/25 bg-amberLight text-status-low">
              <TriangleAlert />
              <AlertTitle>Set up the basics first</AlertTitle>
              <AlertDescription className="text-status-low/90">
                You need {missingSetup.join(", ")} before a purchase order can
                be created.
                <span className="mt-2 flex flex-wrap gap-2">
                  {suppliers.length === 0 && (
                    <ButtonLink
                      className="h-11 rounded-full border-status-low/30 bg-card px-3 text-micro text-status-low"
                      to="/dashboard/suppliers"
                      variant="outline"
                    >
                      Add supplier
                    </ButtonLink>
                  )}
                  {stores.length === 0 && (
                    <ButtonLink
                      className="h-11 rounded-full border-status-low/30 bg-card px-3 text-micro text-status-low"
                      to="/dashboard/locations"
                      variant="outline"
                    >
                      Add location
                    </ButtonLink>
                  )}
                  {products.length === 0 && (
                    <ButtonLink
                      className="h-11 rounded-full border-status-low/30 bg-card px-3 text-micro text-status-low"
                      to="/dashboard/products/add"
                      variant="outline"
                    >
                      Add product
                    </ButtonLink>
                  )}
                </span>
              </AlertDescription>
            </Alert>
          )}

          <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <h2 className="font-semibold text-mainBlack">Who and where</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormBox
                control={control}
                errors={errors.supplierId}
                id="po-supplier"
                inputType="select"
                label="Supplier"
                name="supplierId"
                options={suppliers.map((item) => ({
                  name: `${item.name} · ${item.phone}`,
                  id: item._id,
                }))}
                placeholder="Choose a supplier"
                register={register}
                type="select"
              />
              <FormBox
                control={control}
                errors={errors.storeId}
                id="po-store"
                inputType="select"
                label="Deliver to"
                name="storeId"
                options={stores.map((item) => ({
                  name: item.store.location,
                  id: item._id,
                }))}
                placeholder="Choose a location"
                register={register}
                type="select"
              />
            </div>
            {supplier && (
              <p className="rounded-xl bg-surface-subtle px-3 py-2 text-micro text-softGray">
                {supplier.name} · {supplier.phone}
                {supplier.email ? ` · ${supplier.email}` : ""}
              </p>
            )}
          </section>

          <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold text-mainBlack">Items to order</h2>
              <Button
                className="h-11 rounded-full px-3 text-micro"
                disabled={fields.length >= 100}
                onClick={() =>
                  append({
                    productId: "",
                    variantKey: "",
                    quantity: "1",
                    unitCost: "",
                  })
                }
                type="button"
                variant="outline"
              >
                <Plus aria-hidden="true" />
                Add item
              </Button>
            </div>

            {fields.map((field, index) => {
              const product = products.find(
                (entry) => entry._id === items?.[index]?.productId,
              );
              const line = preview.lines[index];
              return (
                <div
                  className="space-y-3 rounded-2xl border border-border-soft p-3"
                  key={field.id}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-micro font-semibold text-softGray">
                      Item {index + 1}
                    </p>
                    {fields.length > 1 && (
                      <Button
                        aria-label={`Remove item ${index + 1}`}
                        className="size-11 rounded-full text-status-out"
                        onClick={() => remove(index)}
                        type="button"
                        variant="ghost"
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormBox
                      className="sm:col-span-2"
                      control={control}
                      errors={errors.items?.[index]?.productId}
                      id={`po-product-${index}`}
                      inputType="select"
                      label="Product"
                      name={`items.${index}.productId`}
                      onValueChange={(value) => {
                        setValue(`items.${index}.variantKey`, "");
                        const chosen = products.find(
                          (entry) => entry._id === value,
                        );
                        setValue(
                          `items.${index}.unitCost`,
                          chosen
                            ? koboToNairaInput(
                                resolvePurchaseUnitCostKobo(chosen, ""),
                              )
                            : "",
                        );
                      }}
                      options={products.map((item) => ({
                        name: item.name,
                        id: item._id,
                      }))}
                      placeholder="Choose a product"
                      register={register}
                      type="select"
                    />
                    {product && product.variants.length > 1 && (
                      <FormBox
                        className="sm:col-span-2"
                        control={control}
                        errors={errors.items?.[index]?.variantKey}
                        id={`po-variant-${index}`}
                        inputType="select"
                        label="Variant"
                        name={`items.${index}.variantKey`}
                        onValueChange={(value) => {
                          if (!product || !value) return;
                          setValue(
                            `items.${index}.unitCost`,
                            koboToNairaInput(
                              resolvePurchaseUnitCostKobo(product, value),
                            ),
                          );
                        }}
                        options={product.variants.map((variant) => ({
                          name:
                            Object.values(variant.options).join(" / ") ||
                            variant.key,
                          id: variant.key,
                        }))}
                        placeholder="Choose a variant"
                        register={register}
                        type="select"
                      />
                    )}
                    <FormBox
                      errors={errors.items?.[index]?.quantity}
                      id={`po-quantity-${index}`}
                      label="Quantity"
                      name={`items.${index}.quantity`}
                      register={register}
                      type="number"
                    />
                    <FormBox
                      errors={errors.items?.[index]?.unitCost}
                      id={`po-unit-cost-${index}`}
                      label="Unit cost (₦, optional)"
                      name={`items.${index}.unitCost`}
                      placeholder={
                        product
                          ? `Auto: ${formatKobo(
                              resolvePurchaseUnitCostKobo(
                                product,
                                items?.[index]?.variantKey ?? "",
                              ),
                            )}`
                          : "Cost per unit"
                      }
                      register={register}
                      type="number"
                    />
                  </div>
                  {product && (
                    <p className="text-micro text-softGray">
                      {formatKobo(line?.unitCostKobo ?? 0)} ×{" "}
                      {line?.quantity ?? 0} ={" "}
                      <span className="font-semibold text-mainBlack">
                        {formatKobo(line?.lineTotalKobo ?? 0)}
                      </span>
                    </p>
                  )}
                </div>
              );
            })}
            {errors.items?.message && (
              <p className="text-body text-destructive" role="alert">
                {errors.items.message}
              </p>
            )}
          </section>

          <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <h2 className="font-semibold text-mainBlack">Delivery details</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormBox
                errors={errors.expectedDate}
                id="po-expected-date"
                label="Expected date (optional)"
                name="expectedDate"
                register={register}
                type="date"
              />
            </div>
            <FormBox
              errors={errors.note}
              id="po-note"
              inputType="textarea"
              label="Note (optional)"
              name="note"
              placeholder="e.g. Deliver before Friday, call on arrival"
              register={register}
              type="text"
            />
          </section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <section className="rounded-2xl bg-brand-forest p-5 text-white sm:p-6">
            <h2 className="font-semibold">Order summary</h2>
            <dl className="mt-4 space-y-3 text-body">
              <div className="flex justify-between gap-3">
                <dt className="text-white/65">Supplier</dt>
                <dd className="max-w-[60%] truncate text-right font-medium">
                  {supplier?.name ?? "Not selected"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-white/65">Deliver to</dt>
                <dd className="max-w-[60%] truncate text-right font-medium">
                  {store?.store.location ?? "Not selected"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-white/65">Expected</dt>
                <dd className="text-right font-medium">
                  {expectedDate
                    ? new Intl.DateTimeFormat("en-NG", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      }).format(new Date(`${expectedDate}T12:00:00`))
                    : "Not set"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-white/65">Total units</dt>
                <dd className="font-medium tabular-nums">
                  {preview.totalUnits}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-white/15 pt-3 text-body-lg">
                <dt className="font-semibold">Subtotal</dt>
                <dd className="font-semibold tabular-nums">
                  {formatKobo(preview.subtotalKobo)}
                </dd>
              </div>
            </dl>
          </section>

          <Alert className="border-border-soft bg-surface-subtle">
            <Info />
            <AlertTitle>Stock changes on receipt</AlertTitle>
            <AlertDescription>
              Saving a draft does not move stock. Once you mark the order as
              ordered and receive the goods, the quantities are added to the
              delivery location.
            </AlertDescription>
          </Alert>

          <div className="space-y-2">
            <ActionBtn
              className="h-11 w-full rounded-full bg-primary text-body text-primary-foreground hover:bg-primary/90"
              disabled={missingSetup.length > 0}
              loading={createPurchaseOrder.isPending}
              text={
                createPurchaseOrder.isPending
                  ? "Saving…"
                  : "Save & mark ordered"
              }
              onClick={handleSubmit((values) => submit(values, "ordered"))}
              type="button"
            />
            <ActionBtn
              className="h-11 w-full rounded-full text-body"
              disabled={missingSetup.length > 0}
              loading={createPurchaseOrder.isPending}
              form="new-purchase-order-form"
              text="Save as draft"
              type="submit"
              variant="outline"
            />
          </div>
        </aside>
      </form>
    </div>
  );
}
