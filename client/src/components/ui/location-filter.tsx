import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select";
import type { StoreSummary } from "@/types";

/**
 * Location filter shared by the list screens. `value` is the effective store
 * id, or "" for all locations; the page decides what the default is.
 */
export default function LocationFilter({
  stores,
  isError = false,
  isPending = false,
  value,
  onChange,
  hideLabel = false,
}: {
  stores: StoreSummary[];
  isError?: boolean;
  isPending?: boolean;
  /** Store id, or "" for all locations. */
  value: string;
  onChange: (storeId: string) => void;
  /** Renders only the select, without the visible label. */
  hideLabel?: boolean;
}) {
  const select = (
    <Select
      disabled={isPending || isError}
      onValueChange={(next) =>
        onChange(next === "all" || next === null ? "" : next)
      }
      value={value || "all"}
    >
      <SelectTrigger
        aria-label="Filter by location"
        className="h-11 w-full rounded-full sm:w-44"
      >
        <SelectValue>
          {isError
            ? "Locations unavailable"
            : value
              ? (stores.find((store) => store._id === value)?.store.location ??
                "Location")
              : "All locations"}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All locations</SelectItem>
        {stores.map((store) => (
          <SelectItem key={store._id} value={store._id}>
            {store.store.location}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  if (hideLabel) return select;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-caption font-medium text-ink-500">Location</span>
      {select}
    </div>
  );
}
