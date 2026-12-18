import {
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowRightLeft,
  ClipboardCheck,
  PackageCheck,
  SlidersHorizontal,
  Star,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useLocationActivity } from "./api";
import { formatDate } from "@/lib/utils";
import type { LocationActivityType } from "@/types";

const ICONS: Partial<Record<LocationActivityType, LucideIcon>> = {
  adjustment: SlidersHorizontal,
  stocktake: ClipboardCheck,
  archive: Archive,
  restore: ArchiveRestore,
  default: Star,
  threshold: SlidersHorizontal,
  transfer_out: ArrowRightLeft,
  transfer_in: ArrowDownToLine,
  receipt: PackageCheck,
  supplier_return: Undo2,
};

export default function LocationActivityLog({ storeId }: { storeId: string }) {
  const activityQuery = useLocationActivity(storeId);
  const items = activityQuery.data?.body ?? [];

  return (
    <section className="space-y-4">
      <div>
        <h2 className="font-heading text-title font-bold tracking-tight text-mainBlack">
          Activity
        </h2>
        <p className="mt-0.5 text-caption text-softGray">
          Recent stock and setting changes at this location
        </p>
      </div>

      {activityQuery.isPending ? (
        <div aria-hidden="true" className="space-y-2 rounded-2xl border border-border-soft bg-card p-4">
          {[72, 56, 64].map((width) => (
            <div className="flex items-center gap-3" key={width}>
              <div className="size-9 shrink-0 rounded-full bg-surface-subtle" />
              <div className="h-3 rounded-full bg-surface-subtle" style={{ width: `${width}%` }} />
            </div>
          ))}
        </div>
      ) : activityQuery.isError ? (
        <p className="text-sm text-destructive" role="alert">
          Could not load this location’s activity.
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-softGray/40 bg-card p-6 text-sm text-softGray">
          No activity yet. Stock adjustments, counts, and transfers will appear
          here.
        </p>
      ) : (
        <ol className="overflow-hidden rounded-2xl border border-border-soft bg-card shadow-card">
          {items.map((item) => {
            const Icon = ICONS[item.type];
            return (
              <li
                className="flex items-start gap-3 border-b border-border-soft p-4 last:border-b-0"
                key={item._id}
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-mainGreen">
                  {Icon ? (
                    <Icon aria-hidden="true" className="size-4" />
                  ) : (
                    <span aria-hidden="true" className="size-2 rounded-full bg-primary text-primary-foreground" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-sm text-mainBlack">{item.message}</p>
                  <p className="mt-0.5 text-xs text-softGray">
                    {formatDate(item.createdAt)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
