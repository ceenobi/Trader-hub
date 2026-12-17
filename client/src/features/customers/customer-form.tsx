import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { FormBox, type SelectOption } from "@/components/ui/formbox";
import { customerFormSchema } from "@/lib/validations";
import type { CustomerSummary } from "@/types";
import type { CustomerFormValues } from "./api";

type CustomerFormData = z.infer<typeof customerFormSchema>;

const PROFILE_OPTIONS: SelectOption[] = [
  { name: "Retail", id: "retail" },
  { name: "Semi-wholesale", id: "semiWholesale" },
  { name: "Bulk importer", id: "bulkImporter" },
];

export default function CustomerForm({
  initial,
  isSaving,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: CustomerSummary;
  isSaving: boolean;
  submitLabel: string;
  onSubmit: (values: CustomerFormValues) => void;
  onCancel?: () => void;
}) {
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<CustomerFormData>({
    resolver: zodResolver(customerFormSchema),
    mode: "onChange",
    defaultValues: {
      name: initial?.name ?? "",
      phone: initial?.phone ?? "",
      email: initial?.email ?? "",
      notes: initial?.notes ?? "",
      priceProfile: initial?.priceProfile ?? "retail",
      creditLimit:
        initial?.creditLimitKobo != null
          ? String(initial.creditLimitKobo / 100)
          : "",
    },
  });

  const submit = (values: CustomerFormData) => {
    onSubmit({
      name: values.name,
      phone: values.phone,
      ...(values.email && { email: values.email }),
      ...(values.notes && { notes: values.notes }),
      priceProfile: values.priceProfile,
      creditLimitKobo: values.creditLimit
        ? Math.round(Number(values.creditLimit) * 100)
        : null,
    });
  };

  return (
    <form className="space-y-4" noValidate onSubmit={handleSubmit(submit)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormBox
          errors={errors.name}
          id="customer-name"
          label="Name"
          name="name"
          placeholder="e.g. Mama Nkechi"
          register={register}
          type="text"
        />
        <FormBox
          errors={errors.phone}
          id="customer-phone"
          label="Phone"
          name="phone"
          placeholder="e.g. +2348031234567"
          register={register}
          type="tel"
        />
        <FormBox
          errors={errors.email}
          id="customer-email"
          label="Email (optional)"
          name="email"
          placeholder="customer@example.com"
          register={register}
          type="email"
        />
        <FormBox
          control={control}
          errors={errors.priceProfile}
          id="customer-profile"
          inputType="select"
          label="Price profile"
          name="priceProfile"
          options={PROFILE_OPTIONS}
          placeholder="Choose a pricing profile"
          register={register}
          type="select"
        />
        <FormBox
          errors={errors.creditLimit}
          id="customer-credit-limit"
          label="Credit limit (₦, optional)"
          name="creditLimit"
          placeholder="No limit"
          register={register}
          type="number"
        />
        <FormBox
          className="sm:col-span-2"
          errors={errors.notes}
          id="customer-notes"
          inputType="textarea"
          label="Notes (optional)"
          name="notes"
          placeholder="e.g. Buys on credit, pays at month end"
          register={register}
          type="text"
        />
      </div>

      <div className="flex flex-col-reverse md:flex-row flex-wrap justify-end items-center gap-2">
        {onCancel && (
          <Button
            onClick={onCancel}
            type="button"
            variant="outline"
            className="w-full md:w-fit h-11 rounded-full px-4 text-mainBlack hover:bg-surface-subtle"
          >
            Cancel
          </Button>
        )}
        <ActionBtn
          className="w-full md:w-40 h-11 rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90"
          loading={isSaving}
          text={isSaving ? "Saving…" : submitLabel}
          type="submit"
        />
      </div>
    </form>
  );
}
