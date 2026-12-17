import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import { createStoreSchema } from "@/lib/validations";
import { cn } from "@/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Circle } from "lucide-react";
import { Controller, useForm, type DefaultValues } from "react-hook-form";
import type z from "zod";

const storeDetail = [
  {
    id: "shop",
    name: "shop",
    label: "Stall or Shop",
    subText: "Where you sell",
    img: "/shop.png",
  },
  {
    id: "warehouse",
    name: "warehouse",
    label: "Warehouse",
    subText: "Where you store your stock",
    img: "/warehouse.png",
  },
] as const;
const step2Schema = createStoreSchema.pick({
  store: true,
});

type Step2FormData = z.infer<typeof step2Schema>;

type Step2Props = {
  defaultValues?: DefaultValues<Step2FormData>;
  onDraftChange?: (data: Partial<Step2FormData>) => void;
  onBack: (data: Step2FormData) => void;
  onSubmit: (data: Step2FormData) => void;
  isCreatingStore: boolean;
};

export default function Step2({
  defaultValues,
  onDraftChange,
  onBack,
  onSubmit,
  isCreatingStore,
}: Step2Props) {
  const {
    register,
    control,
    handleSubmit,
    getValues,
    watch,
    formState: { errors },
  } = useForm<Step2FormData>({
    resolver: zodResolver(step2Schema),
    mode: "onChange",
    defaultValues,
  });

  // Keep the saved draft in sync while the user types, so "Finish later"
  // and reloads resume with the same values.
  useEffect(() => {
    if (!onDraftChange) return;
    const subscription = watch((values) =>
      onDraftChange(values as Partial<Step2FormData>),
    );
    return () => subscription.unsubscribe();
  }, [onDraftChange, watch]);

  const previousStep = () => {
    onBack(getValues());
  };

  return (
    <>
      <h1 className="w-full max-w-130 text-display leading-tight font-semibold lg:text-display-lg">
        Where do you keep your goods
      </h1>
      <p className="text-base lg:text-lg text-softGray font-medium">
        Start with one place. You can add more stalls and warehouses any time
      </p>
      <form
        className="mt-8 space-y-4"
        noValidate
        onSubmit={handleSubmit(onSubmit)}
      >
        <div>
          <fieldset>
            <legend className="font-bold">Type of place</legend>
            <Controller
              name="store.shop"
              control={control}
              render={({ field }) => (
                <div className="mt-5 flex justify-between gap-4 w-full">
                  {storeDetail.map((item, index) => {
                    const selected = field.value === item.id;
                    const inputId = `store-shop-${item.id}`;

                    return (
                      <div key={item.id} className="relative w-full">
                        <input
                          ref={index === 0 ? field.ref : undefined}
                          id={inputId}
                          type="radio"
                          name={field.name}
                          value={item.id}
                          checked={selected}
                          onChange={() => field.onChange(item.id)}
                          onBlur={field.onBlur}
                          aria-invalid={!!errors.store?.shop}
                          aria-describedby={
                            errors.store?.shop ? "store-shop-error" : undefined
                          }
                          className="peer sr-only"
                        />
                        <label
                          htmlFor={inputId}
                          className={cn(
                            "flex cursor-pointer justify-between items-center w-full border-2 px-3 py-6 rounded-2xl peer-focus-visible:ring-2 peer-focus-visible:ring-mainGreen",
                            selected && "border-mainGreen bg-mainGreen/10",
                          )}
                        >
                          <div className="flex gap-2 items-center">
                            <img src={item.img} alt="" />
                            <div>
                              <h2 className="font-semibold">{item.label}</h2>
                              <p className="text-body text-softGray">
                                {item.subText}
                              </p>
                            </div>
                          </div>
                          <Circle
                            size={16}
                            className={
                              selected ? "fill-mainGreen text-mainGreen" : ""
                            }
                          />
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}
            />
            {errors.store?.shop?.message && (
              <p
                id="store-shop-error"
                role="alert"
                className="text-body text-destructive"
              >
                {errors.store.shop.message}
              </p>
            )}
          </fieldset>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormBox
            label="Location"
            type="text"
            placeholder="Market or area"
            id="store-location"
            register={register}
            errors={errors.store?.location}
            name="store.location"
          />
          <FormBox
            label="Landmark"
            type="text"
            placeholder="Nearby landmark"
            id="store-landmark"
            register={register}
            errors={errors.store?.landmark}
            name="store.landmark"
          />
        </div>
        <div className="flex flex-col-reverse md:flex-row justify-between items-center">
          <Button
            type="button"
            disabled={isCreatingStore}
            className="h-12 w-full md:w-36.75 rounded-full bg-card text-base text-mainBlack"
            onClick={previousStep}
            variant="outline"
          >
            Back
          </Button>
          <Button
            className="h-12 w-full md:w-43.75 rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90"
            type="submit"
            disabled={isCreatingStore}
          >
            {isCreatingStore ? "Creating store..." : <>Continue <ArrowRight /></>}
          </Button>
        </div>
      </form>
    </>
  );
}
