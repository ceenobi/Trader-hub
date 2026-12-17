import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StatTone =
  | "neutral"
  | "brand"
  | "healthy"
  | "low"
  | "warm"
  | "negative";

const TONE_CLASSES: Record<
  StatTone,
  {
    card: string;
    icon: string;
    label: string;
    value: string;
    hint: string;
  }
> = {
  neutral: {
    card: "border-border-soft bg-card",
    icon: "bg-lime-soft text-lime-ink dark:bg-lime/15 dark:text-lime",
    label: "text-softGray",
    value: "text-mainBlack",
    hint: "text-softGray",
  },
  brand: {
    card: "border-ink-950 bg-ink-950 text-white dark:border-chrome-border dark:bg-chrome",
    icon: "bg-lime text-lime-ink",
    label: "text-white/70",
    value: "text-white",
    hint: "text-lime",
  },
  healthy: {
    card: "border-border-soft bg-card",
    icon: "bg-status-healthy-bg text-status-healthy",
    label: "text-softGray",
    value: "text-mainBlack",
    hint: "text-status-healthy",
  },
  low: {
    card: "border-border-soft bg-card",
    icon: "bg-status-low-bg text-status-low",
    label: "text-softGray",
    value: "text-mainBlack",
    hint: "text-status-low",
  },
  warm: {
    card: "border-border-soft bg-card",
    icon: "bg-surface-warm text-warm-ink",
    label: "text-softGray",
    value: "text-mainBlack",
    hint: "text-warm-ink",
  },
  negative: {
    card: "border-border-soft bg-card",
    icon: "bg-status-out-bg text-status-out",
    label: "text-softGray",
    value: "text-status-out",
    hint: "text-status-out",
  },
};

/**
 * Metric tile used across dashboard screens. The icon names the domain, the
 * label names the metric, the value carries the number, and the hint explains
 * it in trader language. One dark `brand` tile per row anchors the set; the
 * rest stay white so the numbers, not the containers, carry the hierarchy.
 */
export default function StatBlock({
  label,
  value,
  hint,
  tone = "neutral",
  icon: Icon,
  action,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: StatTone;
  icon?: LucideIcon;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const classes = TONE_CLASSES[tone];
  return (
    <section
      aria-label={label}
      className={cn(
        "relative flex flex-col rounded-2xl border p-5 shadow-card",
        classes.card,
      )}
    >
      {(Icon || action) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          {Icon ? (
            <span
              className={cn(
                "grid size-10 shrink-0 place-items-center rounded-xl",
                classes.icon,
              )}
            >
              <Icon aria-hidden="true" className="size-5" />
            </span>
          ) : (
            <span aria-hidden="true" />
          )}
          {action}
        </div>
      )}
      <p className={cn("text-caption font-medium", classes.label)}>{label}</p>
      <p
        className={cn(
          "mt-1 font-heading text-[1.75rem] leading-8 font-bold tracking-tight tabular-nums",
          classes.value,
        )}
      >
        {value}
      </p>
      {hint && (
        <p className={cn("mt-1.5 text-micro font-medium", classes.hint)}>
          {hint}
        </p>
      )}
      {children}
    </section>
  );
}
