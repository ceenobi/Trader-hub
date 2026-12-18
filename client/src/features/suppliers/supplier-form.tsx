import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import { supplierFormSchema } from "@/lib/validations";
import type { SupplierSummary } from "@/types";
import type { SupplierFormValues } from "./api";

type SupplierFormData = z.infer<typeof supplierFormSchema>;

export default function SupplierForm({
  initial,
  isSaving,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: SupplierSummary;
  isSaving: boolean;
  submitLabel: string;
  onSubmit: (values: SupplierFormValues) => void;
  onCancel?: () => void;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SupplierFormData>({
    resolver: zodResolver(supplierFormSchema),
    mode: "onChange",
    defaultValues: {
      name: initial?.name ?? "",
      phone: initial?.phone ?? "",
      email: initial?.email ?? "",
      address: initial?.address ?? "",
      notes: initial?.notes ?? "",
    },
  });

  const submit = (values: SupplierFormData) => {
    onSubmit({
      name: values.name,
      phone: values.phone,
      ...(values.email && { email: values.email }),
      ...(values.address && { address: values.address }),
      ...(values.notes && { notes: values.notes }),
    });
  };

  return (
    <form className="space-y-4" noValidate onSubmit={handleSubmit(submit)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormBox
          errors={errors.name}
          id="supplier-name"
          label="Supplier name"
          name="name"
          placeholder="e.g. Lagos Wholesale Ltd"
          register={register}
          type="text"
        />
        <FormBox
          errors={errors.phone}
          id="supplier-phone"
          label="Phone"
          name="phone"
          placeholder="e.g. +2348031234567"
          register={register}
          type="tel"
        />
        <FormBox
          errors={errors.email}
          id="supplier-email"
          label="Email (optional)"
          name="email"
          placeholder="orders@supplier.com"
          register={register}
          type="email"
        />
        <FormBox
          errors={errors.address}
          id="supplier-address"
          label="Address (optional)"
          name="address"
          placeholder="e.g. 12 Idumota Market, Lagos"
          register={register}
          type="text"
        />
        <FormBox
          className="sm:col-span-2"
          errors={errors.notes}
          id="supplier-notes"
          inputType="textarea"
          label="Notes (optional)"
          name="notes"
          placeholder="e.g. Delivers on Tuesdays, gives 7-day credit"
          register={register}
          type="text"
        />
      </div>

      <div className="flex flex-col-reverse items-center gap-2 md:flex-row md:flex-wrap md:justify-end">
        {onCancel && (
          <Button
            className="h-11 w-full rounded-full px-4 text-mainBlack hover:bg-surface-subtle md:w-fit"
            onClick={onCancel}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
        )}
        <ActionBtn
          className="h-11 w-full rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90 md:w-40"
          loading={isSaving}
          text={isSaving ? "Saving…" : submitLabel}
          type="submit"
        />
      </div>
    </form>
  );
}
