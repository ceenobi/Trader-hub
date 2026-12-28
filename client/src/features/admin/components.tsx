import type { ReactNode } from "react";
import { Link } from "react-router";
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AUDIT_ROLE_LABELS,
  BUSINESS_STANDING_LABELS,
  STAFF_ROLE_LABELS,
  STAFF_STATUS_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  WEBHOOK_OUTCOME_LABELS,
} from "@/lib/admin";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import type {
  AdminAlert,
  AdminAuditItem,
  AdminBusinessListItem,
  AdminStaffListItem,
  AdminStaffRole,
  AdminSubscriptionStatus,
  BusinessStanding,
  WebhookOutcome,
} from "@/types";

export function AdminPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground lg:text-[1.75rem]">
          {title}
        </h1>
        {description && (
          <p className="mt-1 max-w-2xl text-body leading-6 text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </header>
  );
}

export function AdminRefreshButton({
  onClick,
  loading = false,
  label = "Refresh",
}: {
  onClick: () => void;
  loading?: boolean;
  label?: string;
}) {
  return (
    <Button
      className="h-11 rounded-full"
      disabled={loading}
      onClick={onClick}
      type="button"
      variant="outline"
    >
      {loading ? (
        <Loader2 aria-hidden="true" className="animate-spin" />
      ) : (
        <RefreshCw aria-hidden="true" />
      )}
      {label}
    </Button>
  );
}

export function AdminErrorState({
  message,
  onRetry,
  title = "Could not load this page",
}: {
  message: string;
  onRetry?: () => void;
  title?: string;
}) {
  return (
    <section
      className="flex flex-col items-start gap-4 rounded-2xl border border-status-out/30 bg-status-out-bg p-6 text-status-out sm:flex-row sm:items-center sm:justify-between"
      role="alert"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card/70">
          <AlertTriangle aria-hidden="true" className="size-5" />
        </span>
        <div>
          <h2 className="font-heading text-title font-bold">{title}</h2>
          <p className="mt-1 text-body leading-6">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button
          className="h-11 rounded-full border-current bg-card/80 text-current hover:bg-card"
          onClick={onRetry}
          type="button"
          variant="outline"
        >
          <RefreshCw aria-hidden="true" />
          Try again
        </Button>
      )}
    </section>
  );
}

export function AdminSectionCard({
  title,
  description,
  action,
  children,
  className,
  id,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6",
        className,
      )}
      id={id}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-heading text-lg font-bold tracking-tight text-foreground">
            {title}
          </h2>
          {description && (
            <p className="mt-1 text-caption leading-5 text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function AdminTableSkeleton({
  rows = 5,
  label = "Loading table",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div
      aria-label={label}
      aria-live="polite"
      className="overflow-hidden rounded-2xl border border-border-soft bg-card shadow-card"
      role="status"
    >
      <div className="hidden bg-surface-subtle/70 px-4 py-3 md:flex md:gap-6">
        {[1, 2, 3, 4].map((cell) => (
          <Skeleton className="h-4 flex-1" key={cell} />
        ))}
      </div>
      <div className="divide-y divide-border-soft">
        {Array.from({ length: rows }).map((_, index) => (
          <div className="flex flex-col gap-2 p-4" key={index}>
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminPageSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading page">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <Skeleton className="h-32 w-full" key={item} />
        ))}
      </div>
      <AdminTableSkeleton rows={4} />
    </div>
  );
}

const TONE_CLASSES = {
  healthy: "border-transparent bg-status-healthy-bg text-status-healthy",
  low: "border-transparent bg-status-low-bg text-status-low",
  out: "border-transparent bg-status-out-bg text-status-out",
  neutral: "border-transparent bg-secondary text-secondary-foreground",
  muted: "border-transparent bg-muted text-muted-foreground",
  accent: "border-transparent bg-accent text-accent-foreground",
} as const;

type Tone = keyof typeof TONE_CLASSES;

function ToneBadge({
  children,
  tone,
  className,
}: {
  children: ReactNode;
  tone: Tone;
  className?: string;
}) {
  return (
    <Badge
      className={cn(
        "h-6 rounded-full px-2.5 text-micro font-semibold",
        TONE_CLASSES[tone],
        className,
      )}
      variant="outline"
    >
      {children}
    </Badge>
  );
}

const STANDING_TONES: Record<BusinessStanding, Tone> = {
  active: "healthy",
  suspended: "out",
  payments_paused: "low",
};

export function BusinessStandingBadge({
  status,
}: {
  status: BusinessStanding;
}) {
  return (
    <ToneBadge tone={STANDING_TONES[status]}>
      {BUSINESS_STANDING_LABELS[status]}
    </ToneBadge>
  );
}

const SUBSCRIPTION_TONES: Record<AdminSubscriptionStatus, Tone> = {
  pending: "muted",
  trialing: "accent",
  active: "healthy",
  past_due: "low",
  non_renewing: "neutral",
  expired: "out",
};

export function SubscriptionStatusBadge({
  status,
}: {
  status: AdminSubscriptionStatus | null;
}) {
  if (!status) {
    return <ToneBadge tone="muted">No subscription</ToneBadge>;
  }
  return (
    <ToneBadge tone={SUBSCRIPTION_TONES[status]}>
      {SUBSCRIPTION_STATUS_LABELS[status]}
    </ToneBadge>
  );
}

const OUTCOME_TONES: Record<WebhookOutcome, Tone> = {
  applied: "healthy",
  duplicate: "neutral",
  ignored: "muted",
  mismatch: "low",
  error: "out",
};

export function WebhookOutcomeBadge({ outcome }: { outcome: WebhookOutcome }) {
  return (
    <ToneBadge tone={OUTCOME_TONES[outcome]}>
      {WEBHOOK_OUTCOME_LABELS[outcome]}
    </ToneBadge>
  );
}

export function PaymentStatusBadge({
  status,
}: {
  status: "pending" | "succeeded" | "failed";
}) {
  const tone: Tone =
    status === "succeeded" ? "healthy" : status === "failed" ? "out" : "low";
  const label =
    status === "succeeded"
      ? "Succeeded"
      : status === "failed"
        ? "Failed"
        : "Pending";
  return <ToneBadge tone={tone}>{label}</ToneBadge>;
}

export function AlertSeverityBadge({
  severity,
}: {
  severity: AdminAlert["severity"];
}) {
  const tone: Tone =
    severity === "high" ? "out" : severity === "medium" ? "low" : "neutral";
  const label =
    severity === "high" ? "High" : severity === "medium" ? "Medium" : "Low";
  return <ToneBadge tone={tone}>{label}</ToneBadge>;
}

export function FlagBadge({
  active,
  activeLabel,
  inactiveLabel,
  activeTone = "healthy",
}: {
  active: boolean;
  activeLabel: string;
  inactiveLabel: string;
  activeTone?: Tone;
}) {
  return (
    <ToneBadge tone={active ? activeTone : "muted"}>
      {active ? activeLabel : inactiveLabel}
    </ToneBadge>
  );
}

export function StatusFlag({
  ok,
  okLabel,
  notOkLabel,
}: {
  ok: boolean;
  okLabel: string;
  notOkLabel: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-caption font-medium",
        ok ? "text-status-healthy" : "text-muted-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-2 rounded-full",
          ok ? "bg-status-healthy" : "bg-ink-300",
        )}
      />
      {ok ? okLabel : notOkLabel}
    </span>
  );
}

export function AdminTenantSummary({
  tenant,
  fallback = "Platform",
}: {
  tenant: { id: string; name: string } | null;
  fallback?: string;
}) {
  if (!tenant) {
    return <span className="text-caption text-muted-foreground">{fallback}</span>;
  }
  return (
    <Link
      className="inline-flex max-w-56 items-center truncate rounded-md text-body font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      title={tenant.name}
      to={`/admin/businesses/${tenant.id}`}
    >
      {tenant.name}
    </Link>
  );
}

export function AdminActorLine({ item }: { item: AdminAuditItem }) {
  const role =
    AUDIT_ROLE_LABELS[item.actorRole] ?? item.actorRole ?? "Unknown";
  return (
    <span className="block truncate text-caption text-muted-foreground">
      {item.actor?.name ?? role}
      {item.actor ? ` · ${role}` : ""}
    </span>
  );
}

export function FilterField({
  id,
  label,
  children,
  className,
}: {
  id: string;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label className="text-caption font-medium text-muted-foreground" htmlFor={id}>
        {label}
      </label>
      {children}
    </div>
  );
}

export function AdminAlertBanner({ message }: { message: string }) {
  return (
    <div
      className="flex items-start gap-2.5 rounded-xl border border-status-out/30 bg-status-out-bg px-4 py-3 text-body text-status-out"
      role="alert"
    >
      <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function AdminIconChip({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="grid size-10 place-items-center rounded-xl bg-lime text-lime-ink">
      <Icon aria-hidden="true" className="size-5" />
    </span>
  );
}

export function AdminBusinessCard({ item }: { item: AdminBusinessListItem }) {
  return (
    <div className="space-y-3 rounded-2xl border border-border-soft bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-body font-semibold text-foreground">
            {item.name}
          </p>
          <p className="text-caption text-muted-foreground">
            Joined {formatDate(item.createdAt)}
          </p>
        </div>
        <BusinessStandingBadge status={item.status} />
      </div>
      <div className="space-y-1 text-caption text-muted-foreground">
        {item.owner ? (
          <>
            <p className="truncate font-medium text-foreground">
              {item.owner.name}
            </p>
            <p className="truncate">{item.owner.email}</p>
            <p>{item.owner.phone || "No phone"}</p>
          </>
        ) : (
          <p>No owner on file</p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-soft pt-3">
        <SubscriptionStatusBadge status={item.subscription.status} />
        <span className="text-caption text-muted-foreground">
          {item.counts.stores}{" "}
          {item.counts.stores === 1 ? "store" : "stores"} ·{" "}
          {item.counts.members}{" "}
          {item.counts.members === 1 ? "member" : "members"}
        </span>
      </div>
    </div>
  );
}

const STAFF_ROLE_TONES: Record<AdminStaffRole, Tone> = {
  admin: "neutral",
  super_admin: "accent",
};

export function StaffRoleBadge({ role }: { role: AdminStaffRole }) {
  return (
    <ToneBadge tone={STAFF_ROLE_TONES[role]}>
      {STAFF_ROLE_LABELS[role]}
    </ToneBadge>
  );
}

export function StaffStatusBadge({ suspended }: { suspended: boolean }) {
  return (
    <ToneBadge tone={suspended ? "out" : "healthy"}>
      {suspended ? STAFF_STATUS_LABELS.suspended : STAFF_STATUS_LABELS.active}
    </ToneBadge>
  );
}

export function AdminStaffCard({
  item,
  isSelf = false,
  action,
}: {
  item: AdminStaffListItem;
  isSelf?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className="space-y-3 rounded-2xl border border-border-soft bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-body font-semibold text-foreground">
            {item.name}
            {isSelf && (
              <span className="ml-1.5 text-caption font-medium text-muted-foreground">
                (You)
              </span>
            )}
          </p>
          <p className="truncate text-caption text-muted-foreground">
            {item.email}
          </p>
        </div>
        <StaffStatusBadge suspended={item.isSuspended} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StaffRoleBadge role={item.role} />
        <FlagBadge
          active={item.twoFactorEnabled}
          activeLabel="2FA enabled"
          inactiveLabel="2FA not set up"
        />
        <FlagBadge
          active={item.emailVerified}
          activeLabel="Email verified"
          inactiveLabel="Email unverified"
        />
      </div>
      <dl className="space-y-1 text-caption text-muted-foreground">
        <div className="flex flex-wrap gap-x-1.5">
          <dt>Joined</dt>
          <dd>{formatDate(item.createdAt)}</dd>
        </div>
        <div className="flex flex-wrap gap-x-1.5">
          <dt>Last sign-in</dt>
          <dd>
            {item.lastLoginAt ? formatDateTime(item.lastLoginAt) : "Never"}
          </dd>
        </div>
      </dl>
      {action && (
        <div className="border-t border-border-soft pt-3">{action}</div>
      )}
    </div>
  );
}
