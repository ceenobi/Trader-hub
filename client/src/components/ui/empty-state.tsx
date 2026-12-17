import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Shared empty state: lime icon chip, Urbanist title, one line of
 * trader-language copy, and at most one clear next action.
 */
export default function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-card px-6 py-14 text-center shadow-card">
      <span className="grid size-14 place-items-center rounded-2xl bg-lime text-lime-ink">
        <Icon aria-hidden="true" className="size-6" />
      </span>
      <h2 className="mt-5 font-heading text-lg font-bold tracking-tight text-mainBlack">
        {title}
      </h2>
      <p className="mt-2 max-w-sm text-body leading-6 text-softGray">
        {description}
      </p>
      {action && <div className="mt-6">{action}</div>}
    </section>
  );
}
