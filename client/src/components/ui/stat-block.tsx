import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StatTone = "neutral" | "brand" | "healthy" | "low" | "warm";

const TONE_CLASSES: Record<
  StatTone,
  { card: string; bar: string; label: string; value: string; hint: string }
> = {
  neutral: {
    card: "border-border-soft bg-card",
    bar: "bg-ink-200",
    label: "text-ink-500",
    value: "text-mainBlack",
    hint: "text-ink-500",
  },
  brand: {
    card: "border-brand-soft bg-brand-soft dark:border-mainGreen/25 dark:bg-mainGreen/10",
    bar: "bg-mainGreen text-white",
    label: "text-brand-forest/70 dark:text-brand-soft/80",
    value: "text-brand-forest dark:text-brand-soft",
    hint: "text-brand-forest/70 dark:text-brand-soft/70",
  },
  healthy: {
    card: "border-status-healthy/15 bg-status-healthy-bg dark:bg-status-healthy/10",
    bar: "bg-status-healthy",
    label: "text-status-healthy/80",
    value: "text-status-healthy",
    hint: "text-status-healthy/80",
  },
  low: {
    card: "border-status-low/15 bg-status-low-bg dark:bg-status-low/10",
    bar: "bg-status-low",
    label: "text-status-low/80",
    value: "text-status-low",
    hint: "text-status-low/80",
  },
  warm: {
    card: "border-surface-warm bg-surface-warm dark:border-warm-ink/20 dark:bg-warm-ink/10",
    bar: "bg-warm-ink",
    label: "text-warm-ink/70",
    value: "text-warm-ink",
    hint: "text-warm-ink/70",
  },
};

/**
 * Metric tile used across dashboard screens. The label names the metric, the
 * value carries the number, and the hint explains it in trader language. Tones
 * are limited to the palette's semantic roles so a row of cards stays coherent.
 */
export default function StatBlock({
  label,
  value,
  hint,
  tone = "neutral",
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: StatTone;
  children?: ReactNode;
}) {
  const classes = TONE_CLASSES[tone];
  return (
    <section
      aria-label={label}
      className={cn("rounded-2xl border p-5", classes.card)}
    >
      <span
        aria-hidden="true"
        className={cn("mb-3 block h-1 w-8 rounded-full", classes.bar)}
      />
      <p className={cn("text-caption font-medium", classes.label)}>{label}</p>
      <p
        className={cn(
          "mt-2 text-heading font-semibold tabular-nums",
          classes.value,
        )}
      >
        {value}
      </p>
      {hint && <p className={cn("mt-1 text-micro", classes.hint)}>{hint}</p>}
      {children}
    </section>
  );
}
