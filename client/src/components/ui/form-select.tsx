import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select";

export type SelectOption = {
  name: string;
  id: string | number;
};

interface FormSelectProps {
  id?: string;
  options?: SelectOption[];
  value?: string;
  onValueChange?: (value: string | null) => void;
  placeholder?: string;
  disabled?: boolean;
  errors?: boolean;
  className?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

export function FormSelect({
  id,
  options = [],
  value,
  onValueChange,
  placeholder = "Select an option",
  disabled = false,
  errors = false,
  className,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: FormSelectProps) {
    
  const selectedOption = options.find(
    (opt) => String(opt.id) === String(value),
  );

  return (
    <Select
      onValueChange={onValueChange}
      value={value ?? ""}
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        className={cn(
          "rounded-2xl bg-white/80 dark:bg-white/10 focus:outline-blue-500 focus:ring-blue-500 py-5",
          errors ? "border-destructive" : "border-2 border-border",
          className,
        )}
      >
        <SelectValue placeholder={placeholder}>
          {selectedOption ? selectedOption.name : null}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="capitalize rounded-sm">
        {options.map((option, index) => (
          <SelectItem key={option.id || index} value={String(option.id)}>
            {option.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}