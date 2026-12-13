import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { cn } from "@/lib/utils";

export type SegmentedControlOption<T extends string> = {
  value: T;
  label: string;
};

type SegmentedControlProps<T extends string> = {
  /** Accessible name for the group. */
  label: string;
  options: ReadonlyArray<SegmentedControlOption<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
};

/**
 * Single-select pill switch, used for the dashboard day/week/month period.
 * Base UI's toggle group owns the keyboard model; clicking the active pill
 * again would deselect everything, so the empty selection is ignored.
 */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: SegmentedControlProps<T>) {
  return (
    <ToggleGroup
      aria-label={label}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full bg-surface-subtle p-1",
        className,
      )}
      onValueChange={(groupValue) => {
        const next = groupValue.find((item) => item !== value);
        if (next) onChange(next as T);
      }}
      value={[value]}
    >
      {options.map((option) => (
        <Toggle
          className="inline-flex min-h-11 items-center justify-center rounded-full px-4 text-base font-medium text-softGray transition-colors select-none hover:not-data-disabled:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen data-pressed:bg-mainGreen data-pressed:text-white data-pressed:hover:bg-mainGreen"
          key={option.value}
          value={option.value}
        >
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
