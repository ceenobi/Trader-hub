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
  autoComplete?: string;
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
  autoComplete,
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
            autoComplete={autoComplete}
            disabled={disabled}
            placeholder={placeholder}
            aria-invalid={errors ? true : undefined}
            aria-describedby={errors?.message ? `${id}-error` : undefined}
            className={cn(
              "rounded-xl border border-border-soft font-normal focus-visible:border-mainGreen focus-visible:ring-2 focus-visible:ring-mainGreen/30",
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
                id={id}
                options={options}
                value={field.value ?? ""}
                onValueChange={(val) => {
                  field.onChange(val);
                  onValueChange?.(val);
                }}
                disabled={disabled}
                errors={!!errors}
                placeholder={placeholder}
                aria-invalid={errors ? true : undefined}
                aria-describedby={errors?.message ? `${id}-error` : undefined}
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
                            "bg-primary text-primary-foreground hover:bg-primary/90",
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
                aria-invalid={errors ? true : undefined}
                aria-describedby={errors?.message ? `${id}-error` : undefined}
                containerClassName="w-full"
                className={cn(errors ? "aria-invalid:border-destructive" : "")}
              >
                <InputOTPGroup className="w-full flex gap-2">
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-xl border text-title"
                    index={0}
                  />
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-xl border text-title"
                    index={1}
                  />
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-xl border text-title"
                    index={2}
                  />
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-xl border text-title"
                    index={3}
                  />
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-xl border text-title"
                    index={4}
                  />
                  <InputOTPSlot
                    className="flex-1 h-14 rounded-xl border text-title"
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
              autoComplete={autoComplete}
              aria-invalid={errors ? true : undefined}
              aria-describedby={errors?.message ? `${id}-error` : undefined}
              className={cn(
                "h-11 rounded-xl bg-card focus-visible:border-mainGreen focus-visible:ring-2 focus-visible:ring-mainGreen/30",
                errors
                  ? "border border-destructive"
                  : "border border-border-soft",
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
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-full border-0 text-micro font-semibold text-ink-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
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
              className={cn("text-body", errors ? "text-destructive" : "")}
            >
              {label}
            </FieldLabel>
            {renderField()}
          </Field>
        </FieldLegend>
      </FieldSet>
      {errors?.message && (
        <FieldError
          id={`${id}-error`}
          className="text-micro text-destructive"
        >
          {String(errors?.message)}
        </FieldError>
      )}
    </div>
  );
}
