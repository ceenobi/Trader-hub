import { cn } from "@/lib/utils";
import { Check, Eye, EyeOff } from "lucide-react";
import {
  Controller,
  type Control,
  type FieldError as FieldErrorType,
  type FieldValues,
  type Path,
  type RegisterOptions,
  type UseFormRegister,
} from "react-hook-form";
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "./field";
import { Input } from "./input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "./input-otp";
import { Textarea } from "./textarea";
import { FormSelect } from "./form-select";
import { Button } from "./button";

export type SelectOption = {
  name: string;
  id: string | number;
  description?: string;
};

type FormFieldProps<T extends FieldValues> = {
  label: string;
  type: string;
  id: string;
  register: UseFormRegister<T>;
  errors?: Pick<FieldErrorType, "message"> | undefined;
  placeholder?: string;
  isVisible?: boolean;
  setIsVisible?: (visible: boolean | ((prev: boolean) => boolean)) => void;
  name: Path<T>;
  className?: string;
  disabled?: boolean;
  defaultValue?: string | Date | number | boolean;
  inputType?:
    | "input"
    | "textarea"
    | "select"
    | "switch"
    | "radio"
    | "otp"
    | "tel"
    | "multibox";
  registerOptions?: RegisterOptions<T>;
  control?: Control<T>;
  options?: SelectOption[];
  styles?: string;
  onValueChange?: (value: string | null) => void;
};

export function FormBox<T extends FieldValues>({
  isVisible,
  setIsVisible,
  label,
  type,
  placeholder,
  id,
  register,
  errors,
  name,
  className,
  disabled = false,
  defaultValue,
  inputType,
  registerOptions,
  control,
  options,
  onValueChange,
  // styles,
}: FormFieldProps<T>) {
  const toggleVisibility = () => setIsVisible?.((prev: boolean) => !prev);

  const renderField = () => {
    switch (inputType ?? type) {
      case "textarea":
        return (
          <Textarea
            id={id}
            {...register(name, registerOptions)}
            disabled={disabled}
            placeholder={placeholder}
            className={cn(
              "rounded-2xl border border-border-soft font-normal focus-visible:border-mainGreen focus-visible:ring-2 focus-visible:ring-mainGreen/30",
              errors ? "border-destructive dark:border-destructive" : "",
            )}
            defaultValue={
              defaultValue instanceof Date
                ? defaultValue.toISOString().split("T")[0]
                : typeof defaultValue === "boolean"
                  ? String(defaultValue)
                  : defaultValue
            }
          />
        );
      case "select":
        return (
          <Controller
            name={name}
            control={control}
            render={({ field }) => (
              <FormSelect
                options={options}
                value={field.value ?? ""}
                onValueChange={(val) => {
                  field.onChange(val);
                  onValueChange?.(val);
                }}
                disabled={disabled}
                errors={!!errors}
                placeholder={placeholder}
              />
            )}
          />
        );
      case "multibox":
        return (
          <Controller
            name={name}
            control={control}
            render={({ field }) => {
              const selectedValues: string[] = Array.isArray(field.value)
                ? field.value.map(String)
                : [];

              return (
                <div className="flex flex-wrap gap-2">
                  {options?.map((option) => {
                    const value = String(option.id);
                    const selected = selectedValues.includes(value);

                    return (
                      <Button
                        key={value}
                        type="button"
                        variant={selected ? "default" : "outline"}
                        aria-pressed={selected}
                        size="lg"
                        className={cn(
                          "border-2",
                          selected &&
                            "bg-mainGreen text-white hover:bg-mainGreen/90",
                        )}
                        onClick={() =>
                          field.onChange(
                            selected
                              ? selectedValues.filter((item) => item !== value)
                              : [...selectedValues, value],
                          )
                        }
                      >
                        {selected && <Check />}
                        {option.name}
                      </Button>
                    );
                  })}
                </div>
              );
            }}
          />
        );
      case "otp":
        return (
          <Controller
            name={name}
            control={control}
            render={({ field }) => (
              <InputOTP
                maxLength={6}
                value={field.value ?? ""}
                onChange={field.onChange}
                containerClassName="w-full"
                className={cn(errors ? "aria-invalid:border-destructive" : "")}
              >
                <InputOTPGroup className="w-full flex gap-2">
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-md border text-lg"
                    index={0}
                  />
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-md border text-lg"
                    index={1}
                  />
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-md border text-lg"
                    index={2}
                  />
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-md border text-lg"
                    index={3}
                  />
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-md border text-lg"
                    index={4}
                  />
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-md border text-lg"
                    index={5}
                  />
                </InputOTPGroup>
              </InputOTP>
            )}
          />
        );
      default:
        return (
          <div className="relative">
            <Input
              type={isVisible ? "text" : type}
              placeholder={placeholder}
              className={cn(
                "rounded-2xl bg-white/80 py-5.5 focus-visible:border-mainGreen focus-visible:ring-2 focus-visible:ring-mainGreen/30 dark:bg-white/10",
                errors
                  ? "border-2 border-destructive"
                  : "border-2 border-border",
              )}
              id={id}
              {...register(name, registerOptions)}
              disabled={disabled}
              defaultValue={
                defaultValue instanceof Date
                  ? defaultValue.toISOString().split("T")[0]
                  : typeof defaultValue === "boolean"
                    ? String(defaultValue)
                    : defaultValue
              }
            />
            {type === "password" && (
              <button
                type="button"
                aria-label={isVisible ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 px-3 text-xs border-0 focus:outline-none font-semibold cursor-pointer text-gray-500"
                onClick={toggleVisibility}
              >
                {isVisible ? <EyeOff /> : <Eye />}
              </button>
            )}
          </div>
        );
    }
  };

  return (
    <div className={`${className}`}>
      <FieldSet>
        <FieldLegend className="w-full relative">
          <Field>
            <FieldLabel
              htmlFor={id}
              className={cn("text-sm", errors ? "text-destructive" : "")}
            >
              {label}
            </FieldLabel>
            {renderField()}
          </Field>
        </FieldLegend>
      </FieldSet>
      {errors?.message && (
        <FieldError className="text-xs text-destructive">
          {String(errors?.message)}
        </FieldError>
      )}
    </div>
  );
}
