import { useMemo, useState } from "react";
import { CheckCircle2, MapPin, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  filterPickItems,
  loadPickedKeys,
  matchPickScan,
  pickListStorageKey,
  pickProgress,
  reconcilePickedKeys,
  savePickedKeys,
} from "@/lib/pick-list";
import { cn } from "@/lib/utils";
import type { PickListItem } from "@/types";

type PickListProps = {
  /** Stable id for saving tick-offs on this device, e.g. `invoice:<id>`. */
  scope: string;
  items: PickListItem[];
  locationLabel: string;
  title?: string;
  description?: string;
};

export default function PickList({
  scope,
  items,
  locationLabel,
  title = "Pick list",
  description,
}: PickListProps) {
  const storageKey = pickListStorageKey(scope);
  const [picked, setPicked] = useState<string[]>(() =>
    reconcilePickedKeys(loadPickedKeys(storageKey), items),
  );
  const [query, setQuery] = useState("");

  const activePicked = useMemo(
    () => reconcilePickedKeys(picked, items),
    [picked, items],
  );
  const pickedSet = useMemo(() => new Set(activePicked), [activePicked]);
  const progress = pickProgress(items, activePicked);
  const progressPercent =
    progress.total > 0
      ? Math.round((progress.picked / progress.total) * 100)
      : 0;
  const allPicked = progress.total > 0 && progress.picked === progress.total;
  const visibleItems = filterPickItems(query, items);
  const scanId = `pick-scan-${scope.replace(/[^a-zA-Z0-9_-]/g, "-")}`;

  const updatePicked = (next: string[]) => {
    setPicked(next);
    savePickedKeys(storageKey, next);
  };

  const toggle = (key: string, force?: boolean) => {
    const isPicked = pickedSet.has(key);
    const shouldPick = force ?? !isPicked;
    if (shouldPick === isPicked) return;
    updatePicked(
      shouldPick
        ? [...activePicked, key]
        : activePicked.filter((item) => item !== key),
    );
  };

  const handleScan = () => {
    const match = matchPickScan(query, items);
    if (!match) return;
    const already = pickedSet.has(match.key);
    toggle(match.key, true);
    setQuery("");
    toast.success(
      already ? `${match.name} was already picked.` : `Picked ${match.name}.`,
    );
  };

  return (
    <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold text-mainBlack">
            <CheckCircle2 aria-hidden="true" className="size-4 text-mainGreen" />
            {title}
          </h2>
          <p className="mt-1 text-body text-softGray">
            Pick from{" "}
            <span className="font-medium text-mainBlack">{locationLabel}</span>
            {description ? ` · ${description}` : ""}
          </p>
        </div>
        {activePicked.length > 0 && (
          <Button
            className="h-11 rounded-full"
            onClick={() => updatePicked([])}
            type="button"
            variant="outline"
          >
            <RotateCcw aria-hidden="true" />
            Reset
          </Button>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between gap-3 text-body">
          <span className="font-medium text-mainBlack">
            {allPicked
              ? "All items picked"
              : `${progress.picked} of ${progress.total} picked`}
          </span>
          <span className="tabular-nums text-softGray">
            {progressPercent}%
          </span>
        </div>
        <div
          aria-label="Pick list progress"
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={progressPercent}
          className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-subtle"
          role="progressbar"
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width]",
              allPicked ? "bg-status-healthy" : "bg-primary",
            )}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          handleScan();
        }}
      >
        <label className="sr-only" htmlFor={scanId}>
          Scan SKU or search items
        </label>
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-softGray"
          />
          <Input
            autoComplete="off"
            className="h-11 rounded-xl border-border-soft bg-card pl-9"
            id={scanId}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder="Scan SKU or search name, shelf…"
            type="search"
            value={query}
          />
        </div>
        <p className="mt-1 text-micro text-softGray">
          Scan a variant SKU and press Enter to tick it off, or type to filter.
        </p>
      </form>

      {visibleItems.length === 0 ? (
        <p className="rounded-2xl bg-surface-subtle p-4 text-body text-softGray">
          {items.length === 0
            ? "Nothing to pick."
            : `No items match “${query.trim()}”.`}
        </p>
      ) : (
        <ul className="space-y-2">
          {visibleItems.map((item) => {
            const isPicked = pickedSet.has(item.key);
            return (
              <li key={item.key}>
                <label
                  className={cn(
                    "flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border border-border-soft p-3 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-mainGreen",
                    isPicked
                      ? "bg-surface-subtle"
                      : "bg-card hover:bg-surface-subtle",
                  )}
                >
                  <input
                    checked={isPicked}
                    className="size-5 shrink-0 accent-mainGreen"
                    onChange={() => toggle(item.key)}
                    type="checkbox"
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block truncate text-body font-medium",
                        isPicked
                          ? "text-softGray line-through"
                          : "text-mainBlack",
                      )}
                    >
                      {item.name}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-micro text-softGray">
                      {item.variantKey && <span>{item.variantKey}</span>}
                      {item.sku && (
                        <span className="font-mono">{item.sku}</span>
                      )}
                      {item.binLocation ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-lime-soft px-2 py-0.5 font-semibold text-lime-ink dark:bg-lime/15 dark:text-lime">
                          <MapPin aria-hidden="true" className="size-3" />
                          Shelf {item.binLocation}
                        </span>
                      ) : (
                        <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-softGray">
                          No shelf set
                        </span>
                      )}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-1 text-body font-semibold tabular-nums",
                      isPicked
                        ? "bg-surface-subtle text-softGray"
                        : "bg-lime-soft text-lime-ink dark:bg-lime/15 dark:text-lime",
                    )}
                  >
                    × {item.quantity}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
