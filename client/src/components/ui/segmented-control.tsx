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
 * Single-select pill switch, used for dashboard periods and list filters.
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
        "inline-flex items-center gap-0.5 rounded-full border border-border-soft bg-card p-1 shadow-card",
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
          className="inline-flex min-h-9 items-center justify-center rounded-full px-3.5 text-sm font-medium text-softGray transition-colors select-none hover:not-data-disabled:bg-surface-subtle hover:not-data-disabled:text-mainBlack focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-pressed:bg-primary data-pressed:text-primary-foreground data-pressed:hover:bg-primary"
          key={option.value}
          value={option.value}
        >
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
