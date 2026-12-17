import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Summary row for `StatBlock` tiles. On small screens the tiles scroll
 * horizontally with snap points (the next card peeks in to advertise the
 * scroll); from `sm` up it becomes the normal grid. Keep the row to
 * glanceable metrics: one line of context per tile, no long copy.
 */
export default function StatStrip({
  label,
  columns = 3,
  className,
  children,
}: {
  /** Accessible name announced for the row, e.g. "Invoice summary". */
  label: string;
  /** Grid columns at `sm` and up. */
  columns?: 2 | 3 | 4;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () =>
      setScrollable(element.scrollWidth > element.clientWidth + 1);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    for (const child of Array.from(element.children)) {
      observer.observe(child);
    }
    return () => observer.disconnect();
  }, [children]);

  return (
    <section
      aria-label={label}
      className={cn(
        "-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-4 pb-1 scroll-px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        "[&>*]:min-w-64 [&>*]:shrink-0 [&>*]:snap-start",
        "rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen",
        "sm:mx-0 sm:grid sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 sm:[&>*]:min-w-0",
        columns === 2 && "sm:grid-cols-2",
        columns === 3 && "sm:grid-cols-3",
        columns === 4 && "sm:grid-cols-2 xl:grid-cols-4",
        className,
      )}
      ref={ref}
      tabIndex={scrollable ? 0 : undefined}
    >
      {children}
    </section>
  );
}
