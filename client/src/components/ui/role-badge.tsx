import { Crown } from "lucide-react";
import { ROLE_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { TenantRole } from "@/types";

/**
 * Team role chip. Owner is the only accented role; every other role is
 * neutral so status colours keep meaning stock/payment state.
 */
export default function RoleBadge({
  role,
  className,
}: {
  role: TenantRole;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-micro font-semibold",
        role === "owner"
          ? "bg-brand-soft text-brand-forest dark:bg-mainGreen/15 dark:text-brand-soft"
          : "bg-surface-subtle text-ink-500",
        className,
      )}
    >
      {role === "owner" && <Crown aria-hidden="true" className="size-3" />}
      {ROLE_LABELS[role]}
    </span>
  );
}
