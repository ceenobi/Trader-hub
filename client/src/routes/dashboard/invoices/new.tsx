import { useMemo } from "react";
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
import { useCustomers } from "@/features/customers/api";
import { useCreateInvoice } from "@/features/invoices/api";
import { useProducts } from "@/features/products/api";
import { useStores } from "@/features/stores/api";
import { formatKobo } from "@/lib/utils";
import { invoiceFormSchema } from "@/lib/validations";
import type { CustomerPriceProfile, ProductListItem } from "@/types";

type InvoiceFormData = z.infer<typeof invoiceFormSchema>;

const toKobo = (naira: string): number => Math.round(Number(naira) * 100);

const resolveSuggestedPriceKobo = (
  product: ProductListItem,
  variantKey: string,
  profile: CustomerPriceProfile,
  quantity: number,
): number => {
  const variant =
    product.variants.find((entry) => entry.key === variantKey) ??
    product.variants[0];
  const prices = variant?.prices ?? product.prices;
  const base =
    profile === "semiWholesale"
      ? (prices.semiWholesalePriceKobo ?? prices.retailPriceKobo)
      : profile === "bulkImporter"
        ? (prices.bulkImporterPriceKobo ?? prices.retailPriceKobo)
        : prices.retailPriceKobo;
  const priceBreaks = variant?.priceBreaks ?? product.priceBreaks ?? [];
  const applicable = priceBreaks
    .filter((priceBreak) => priceBreak.minimumQuantity <= quantity)
    .sort((left, right) => right.minimumQuantity - left.minimumQuantity)[0];
  return applicable?.unitPriceKobo ?? base;
};

export default function NewInvoice() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const customersQuery = useCustomers({ limit: 100 });
  const storesQuery = useStores();
  const productsQuery = useProducts({ limit: 100 });
  const createInvoice = useCreateInvoice();

  const customers = useMemo(
    () => customersQuery.data?.body.items ?? [],
    [customersQuery.data],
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
  } = useForm<InvoiceFormData>({
    resolver: zodResolver(invoiceFormSchema),
    mode: "onChange",
    defaultValues: {
      customerId: searchParams.get("customerId") ?? "",
      storeId: "",
      items: [
        { productId: "", variantKey: "", quantity: "1", unitPrice: "" },
      ],
      discount: "",
      dueDate: "",
      note: "",
      carryPreviousBalance: false,
      overrideCreditLimit: false,
      overrideReason: "",
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  const items = useWatch({ control, name: "items" });
  const customerId = useWatch({ control, name: "customerId" });
  const storeId = useWatch({ control, name: "storeId" });
  const discount = useWatch({ control, name: "discount" });
  const carryPreviousBalance = useWatch({
    control,
    name: "carryPreviousBalance",
  });
  const overrideCreditLimit = useWatch({
    control,
    name: "overrideCreditLimit",
  });

  const customer = customers.find((item) => item._id === customerId);
  const profile: CustomerPriceProfile = customer?.priceProfile ?? "retail";

  const preview = useMemo(() => {
    const lines = (items ?? []).map((item) => {
      const product = products.find((entry) => entry._id === item.productId);
      const quantity = Math.max(0, Math.floor(Number(item.quantity) || 0));
      const suggestedKobo = product
        ? resolveSuggestedPriceKobo(
            product,
            item.variantKey,
            profile,
            quantity,
          )
        : 0;
      const unitKobo =
        item.unitPrice === "" ? suggestedKobo : toKobo(item.unitPrice);
      return {
        product,
        quantity,
        suggestedKobo,
        unitKobo,
        lineTotalKobo: unitKobo * quantity,
      };
    });
    const subtotalKobo = lines.reduce(
      (total, line) => total + line.lineTotalKobo,
      0,
    );
    const discountKobo = Math.min(toKobo(discount || "0") || 0, subtotalKobo);
    const carriedKobo = carryPreviousBalance
      ? (customer?.balanceKobo ?? 0)
      : 0;
    return {
      lines,
      subtotalKobo,
      discountKobo,
      carriedKobo,
      totalKobo: subtotalKobo - discountKobo + carriedKobo,
    };
  }, [items, products, profile, discount, carryPreviousBalance, customer]);

  const availableAtSource = (
    product: ProductListItem,
    variantKey: string,
  ): number => {
    const variant =
      product.variants.find(
        (entry) => entry.key === (variantKey || product.variants[0]?.key),
      ) ?? product.variants[0];
    return (variant?.stockByLocation ?? [])
      .filter(
        (row) => row.storeId === storeId && (row.condition ?? "new") === "new",
      )
      .reduce((total, row) => total + row.quantity, 0);
  };

  // Matches the server's credit check: existing debt plus the new goods.
  const projectedDebtKobo =
    (customer?.balanceKobo ?? 0) + preview.subtotalKobo - preview.discountKobo;
  const creditLimitKobo = customer?.creditLimitKobo ?? null;
  const creditExceeded =
    creditLimitKobo !== null && projectedDebtKobo > creditLimitKobo;

  const missingSetup = [
    customers.length === 0 ? "a customer" : null,
    stores.length === 0 ? "a location" : null,
    products.length === 0 ? "a product" : null,
  ].filter((value): value is string => Boolean(value));
  const setupPending =
    customersQuery.isPending ||
    storesQuery.isPending ||
    productsQuery.isPending;
  const setupFailed =
    customersQuery.isError || storesQuery.isError || productsQuery.isError;

  // Lines that ask for more than the source location holds. The server
  // enforces this too; the client catches it before submitting.
  const stockShortfalls = (items ?? []).flatMap((item, index) => {
    const line = preview.lines[index];
    if (!line?.product || !storeId || line.quantity <= 0) return [];
    const available = availableAtSource(line.product, item.variantKey);
    return line.quantity > available
      ? [
          {
            name: line.product.name,
            requested: line.quantity,
            available,
          },
        ]
      : [];
  });

  const submit = (values: InvoiceFormData) => {
    if (stockShortfalls.length > 0) {
      toast.error(
        `Not enough stock at the selected location for ${stockShortfalls
          .map((shortfall) => shortfall.name)
          .join(", ")}.`,
      );
      return;
    }

    const invoiceItems = values.items.map((item) => ({
      productId: item.productId,
      ...(item.variantKey && { variantKey: item.variantKey }),
      quantity: Number(item.quantity),
      ...(item.unitPrice !== "" && {
        unitPriceKobo: toKobo(item.unitPrice),
      }),
    }));

    createInvoice.mutate(
      {
        customerId: values.customerId,
        storeId: values.storeId,
        items: invoiceItems,
        ...(values.discount && { discountKobo: toKobo(values.discount) }),
        carryPreviousBalance: values.carryPreviousBalance,
        ...(values.dueDate && {
          dueDate: new Date(values.dueDate).toISOString(),
        }),
        ...(values.note && { note: values.note }),
        ...(values.overrideCreditLimit && {
          overrideCreditLimit: true,
          ...(values.overrideReason && {
            overrideReason: values.overrideReason,
          }),
        }),
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          navigate(
            `/dashboard/invoices/${encodeURIComponent(response.body.invoice._id)}`,
          );
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex items-center gap-4">
        <ButtonLink
          aria-label="Back to invoices"
          className="flex size-11 shrink-0 items-center justify-center rounded-full p-2"
          to="/dashboard/invoices"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
        </ButtonLink>
        <div className="min-w-0">
          <p className="hidden text-caption font-medium text-ink-500 md:block">
            Sell
          </p>
          <h1 className="truncate text-title font-semibold text-mainBlack lg:text-heading">
            New invoice
          </h1>
        </div>
      </header>

      <form
        className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(18rem,0.9fr)]"
        id="new-invoice-form"
        noValidate
        onSubmit={handleSubmit(submit)}
      >
        <div className="space-y-5">
          {setupFailed && (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Some data could not load</AlertTitle>
              <AlertDescription>
                Refresh the page and try again before creating this invoice.
              </AlertDescription>
            </Alert>
          )}

          {!setupPending && missingSetup.length > 0 && (
            <Alert className="border-status-low/25 bg-amberLight text-status-low">
              <TriangleAlert />
              <AlertTitle>Set up the basics first</AlertTitle>
              <AlertDescription className="text-status-low/90">
                You need {missingSetup.join(", ")} before an invoice can be
                created.
                <span className="mt-2 flex flex-wrap gap-2">
                  {customers.length === 0 && (
                    <ButtonLink
                      className="h-11 rounded-full border-status-low/30 bg-card px-3 text-micro text-status-low"
                      to="/dashboard/customers/add"
                      variant="outline"
                    >
                      Add customer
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

          {stockShortfalls.length > 0 && (
            <Alert
              className="border-status-out/30 bg-status-out-bg text-status-out"
              variant="destructive"
            >
              <TriangleAlert />
              <AlertTitle>Not enough stock at this location</AlertTitle>
              <AlertDescription className="text-status-out/80">
                {stockShortfalls
                  .map(
                    (shortfall) =>
                      `${shortfall.name}: ${shortfall.requested} requested, ${shortfall.available} available`,
                  )
                  .join(" · ")}
                . Reduce the quantity, choose another location, or move stock
                here first.
              </AlertDescription>
            </Alert>
          )}
          <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <h2 className="font-semibold text-mainBlack">Who and where</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormBox
                control={control}
                errors={errors.customerId}
                id="invoice-customer"
                inputType="select"
                label="Customer"
                name="customerId"
                onValueChange={() =>
                  setValue("carryPreviousBalance", false)
                }
                options={customers.map((item) => ({
                  name: `${item.name} · ${item.phone}`,
                  id: item._id,
                }))}
                placeholder="Choose a customer"
                register={register}
                type="select"
              />
              <FormBox
                control={control}
                errors={errors.storeId}
                id="invoice-store"
                inputType="select"
                label="Stock leaves from"
                name="storeId"
                options={stores.map((store) => ({
                  name: store.store.location,
                  id: store._id,
                }))}
                placeholder="Choose a location"
                register={register}
                type="select"
              />
            </div>
            {customer && (
              <p className="rounded-xl bg-surface-subtle px-3 py-2 text-micro text-softGray">
                {customer.name} owes {formatKobo(customer.balanceKobo)} across{" "}
                {customer.openInvoices} open{" "}
                {customer.openInvoices === 1 ? "invoice" : "invoices"} ·{" "}
                {customer.priceProfile === "retail"
                  ? "retail"
                  : customer.priceProfile === "semiWholesale"
                    ? "semi-wholesale"
                    : "bulk importer"}{" "}
                pricing
              </p>
            )}
          </section>

          <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold text-mainBlack">Items</h2>
              <Button
                className="h-11 rounded-full px-3 text-micro"
                disabled={fields.length >= 10}
                onClick={() =>
                  append({
                    productId: "",
                    variantKey: "",
                    quantity: "1",
                    unitPrice: "",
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
              const availableHere = product
                ? availableAtSource(
                    product,
                    items?.[index]?.variantKey ?? "",
                  )
                : 0;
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
                      id={`invoice-product-${index}`}
                      inputType="select"
                      label="Product"
                      name={`items.${index}.productId`}
                      onValueChange={() => {
                        setValue(`items.${index}.variantKey`, "");
                        setValue(`items.${index}.unitPrice`, "");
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
                        control={control}
                        errors={errors.items?.[index]?.variantKey}
                        id={`invoice-variant-${index}`}
                        inputType="select"
                        label="Variant"
                        name={`items.${index}.variantKey`}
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
                      id={`invoice-quantity-${index}`}
                      label="Quantity"
                      name={`items.${index}.quantity`}
                      register={register}
                      type="number"
                    />
                    <FormBox
                      errors={errors.items?.[index]?.unitPrice}
                      id={`invoice-price-${index}`}
                      label="Unit price (₦, optional)"
                      name={`items.${index}.unitPrice`}
                      placeholder={
                        product
                          ? `Auto: ${formatKobo(line?.suggestedKobo ?? 0)}`
                          : "Auto from price list"
                      }
                      register={register}
                      type="number"
                    />
                  </div>
                  {product && (
                    <p className="text-micro text-softGray">
                      {formatKobo(line?.unitKobo ?? 0)} × {line?.quantity ?? 0}{" "}
                      ={" "}
                      <span className="font-semibold text-mainBlack">
                        {formatKobo(line?.lineTotalKobo ?? 0)}
                      </span>
                      {line &&
                        line.unitKobo !== line.suggestedKobo &&
                        ` · price list is ${formatKobo(line.suggestedKobo)}`}
                    </p>
                  )}
                  {product &&
                    storeId &&
                    line &&
                    line.quantity > availableHere && (
                      <p
                        className="flex items-center gap-1.5 text-micro font-medium text-status-low"
                        role="alert"
                      >
                        <TriangleAlert
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                        />
                        {availableHere === 0
                          ? "None available at this location."
                          : `Only ${availableHere} available at this location.`}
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
            <h2 className="font-semibold text-mainBlack">Terms</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormBox
                errors={errors.discount}
                id="invoice-discount"
                label="Discount (₦, optional)"
                name="discount"
                placeholder="0"
                register={register}
                type="number"
              />
              <FormBox
                errors={errors.dueDate}
                id="invoice-due-date"
                label="Due date (optional)"
                name="dueDate"
                register={register}
                type="date"
              />
            </div>
            <label className="flex min-h-11 items-center gap-2 text-body text-mainBlack">
              <input
                className="size-4 accent-mainGreen"
                disabled={!customer || customer.balanceKobo <= 0}
                type="checkbox"
                {...register("carryPreviousBalance")}
              />
              Add previous balance
              {customer && ` (${formatKobo(customer.balanceKobo)})`}
            </label>
            {carryPreviousBalance &&
              customer &&
              customer.balanceKobo > 0 && (
                <p className="text-micro text-softGray">
                  Adds {formatKobo(customer.balanceKobo)} already owed. A
                  payment on this bill settles the oldest open bills first.
                </p>
              )}
            <FormBox
              errors={errors.note}
              id="invoice-note"
              inputType="textarea"
              label="Note for the customer (optional)"
              name="note"
              placeholder="e.g. Balance can be paid at the end of the month"
              register={register}
              type="text"
            />
            {creditExceeded && (
              <Alert className="border-status-low/25 bg-amberLight text-status-low">
                <TriangleAlert />
                <AlertTitle>Over the credit limit</AlertTitle>
                <AlertDescription className="text-status-low/90">
                  This bill takes {customer?.name}&apos;s debt to{" "}
                  {formatKobo(projectedDebtKobo)} against a{" "}
                  {formatKobo(creditLimitKobo ?? 0)} limit. The invoice will be
                  rejected unless an owner overrides it below.
                </AlertDescription>
              </Alert>
            )}
            <label className="flex min-h-11 items-center gap-2 text-body text-mainBlack">
              <input
                className="size-4 accent-mainGreen"
                type="checkbox"
                {...register("overrideCreditLimit")}
              />
              Override the customer&apos;s credit limit (owner only)
            </label>
            {overrideCreditLimit && (
              <FormBox
                errors={errors.overrideReason}
                id="invoice-override-reason"
                label="Reason for the override"
                name="overrideReason"
                placeholder="Why is this credit sale allowed?"
                register={register}
                type="text"
              />
            )}
          </section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <section className="rounded-2xl bg-brand-forest p-5 text-white sm:p-6">
            <h2 className="font-semibold">Invoice summary</h2>
            <dl className="mt-4 space-y-3 text-body">
              <div className="flex justify-between gap-3">
                <dt className="text-white/65">Customer</dt>
                <dd className="max-w-[60%] truncate text-right font-medium">
                  {customer?.name ?? "Not selected"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-white/65">Subtotal</dt>
                <dd className="font-medium tabular-nums">
                  {formatKobo(preview.subtotalKobo)}
                </dd>
              </div>
              {preview.discountKobo > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-white/65">Discount</dt>
                  <dd className="font-medium tabular-nums">
                    -{formatKobo(preview.discountKobo)}
                  </dd>
                </div>
              )}
              {preview.carriedKobo > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-white/65">Previous balance</dt>
                  <dd className="font-medium tabular-nums">
                    {formatKobo(preview.carriedKobo)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-3 border-t border-white/15 pt-3 text-body-lg">
                <dt className="font-semibold">Total</dt>
                <dd className="font-semibold tabular-nums">
                  {formatKobo(preview.totalKobo)}
                </dd>
              </div>
            </dl>
          </section>

          <Alert className="border-border-soft bg-surface-subtle">
            <Info />
            <AlertTitle>What happens next</AlertTitle>
            <AlertDescription>
              Stock leaves the location as soon as this invoice is created.
              Share the customer link on WhatsApp: they pay without an account
              and this bill updates automatically. Cancel it while unpaid to
              return the stock.
            </AlertDescription>
          </Alert>

          <ActionBtn
            className="h-11 w-full rounded-full bg-mainGreen text-body text-white hover:bg-mainGreen/90"
            disabled={stockShortfalls.length > 0}
            form="new-invoice-form"
            loading={createInvoice.isPending}
            text={
              createInvoice.isPending ? "Creating…" : "Create invoice"
            }
            type="submit"
          />
        </aside>
      </form>
    </div>
  );
}
