import { cn } from "@/lib/utils";

/** Small count bubble for a nav item. Renders nothing at zero. */
export function NavBadge({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  if (count <= 0) return null;

  return (
    <span
      className={cn(
        "inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-lime px-1.5 text-[10px] font-bold leading-5 text-lime-ink",
        className,
      )}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

/** Dot variant for collapsed navigation. */
export function NavBadgeDot({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  if (count <= 0) return null;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute -right-0.5 -top-0.5 size-2 rounded-full bg-lime ring-2 ring-sidebar",
        className,
      )}
    />
  );
}
