import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * One section of a marketing page: the shared max width, gutters and vertical
 * rhythm. `bordered` draws the hairline used between stacked sections.
 */
export function MarketingSection({
  id,
  children,
  className,
  bordered = true,
  width = "default",
}: {
  id?: string;
  children: ReactNode;
  className?: string;
  bordered?: boolean;
  /** "narrow" is for prose and forms; "default" is the full page grid. */
  width?: "default" | "narrow";
}) {
  return (
    <section
      id={id}
      className={cn(
        "scroll-mt-20",
        bordered && "border-b border-border-soft",
        className,
      )}
    >
      <div
        className={cn(
          "mx-auto w-full px-4 py-14 sm:px-6",
          width === "narrow" ? "max-w-3xl" : "max-w-6xl",
        )}
      >
        {children}
      </div>
    </section>
  );
}
