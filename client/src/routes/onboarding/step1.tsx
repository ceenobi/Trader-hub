import { useEffect } from "react";
import { FormBox } from "@/components/ui/formbox";
import { Button } from "@/components/ui/button";
import { createStoreSchema, STORE_CATEGORY_TYPES } from "@/lib/validations";
import { STORE_CATEGORY_LABELS } from "@/lib/constants";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type z from "zod";
import { ArrowRight } from "lucide-react";
import type { DefaultValues } from "react-hook-form";

const categoryOptions = STORE_CATEGORY_TYPES.map((category) => ({
  id: category,
  name: STORE_CATEGORY_LABELS[category],
}));

const step1Schema = createStoreSchema.pick({
  businessName: true,
  category: true,
  address: true,
});

type Step1FormData = z.infer<typeof step1Schema>;

type Step1Props = {
  defaultValues?: DefaultValues<Step1FormData>;
  onDraftChange?: (data: Partial<Step1FormData>) => void;
  onSubmit: (data: Step1FormData) => void;
};

export default function Step1({
  defaultValues,
  onDraftChange,
  onSubmit,
}: Step1Props) {
  const {
    register,
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<Step1FormData>({
    resolver: zodResolver(step1Schema),
    mode: "onChange",
    defaultValues,
  });

  // Save partial input too, so a reload resumes the draft, not just a
  // submitted step.
  useEffect(() => {
    if (!onDraftChange) return;
    const subscription = watch((values) =>
      onDraftChange(values as Partial<Step1FormData>),
    );
    return () => subscription.unsubscribe();
  }, [onDraftChange, watch]);

  return (
    <>
      <h1 className="w-full max-w-125 text-display leading-tight font-semibold lg:text-display-lg">
        Tell us about your business
      </h1>
      <p className="text-base lg:text-lg text-softGray font-medium">
        This appears on every invoice you send. Type below and watch it
        update{" "}
      </p>
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="mt-8 space-y-4"
        noValidate
      >
        <FormBox
          label="Business name"
          type="text"
          placeholder="Your business name"
          id="businessName"
          register={register}
          errors={errors.businessName}
          name="businessName"
        />
        <FormBox
          label="What do you sell?"
          type="multibox"
          placeholder="Select a category"
          id="category"
          register={register}
          errors={errors.category}
          name="category"
          inputType="multibox"
          control={control}
          options={categoryOptions}
        />
        <FormBox
          label="Business location"
          type="text"
          placeholder="Street address"
          id="address"
          register={register}
          errors={errors.address}
          name="address"
        />
        <div className="flex justify-end">
          <Button
            className="h-12 w-full md:w-43.75 rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90"
            type="submit"
          >
            Continue <ArrowRight />
          </Button>
        </div>
      </form>
    </>
  );
}
