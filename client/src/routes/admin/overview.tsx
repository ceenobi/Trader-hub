import { Link } from "react-router";
import {
  Activity,
  Ban,
  Building2,
  CircleCheck,
  Clock,
  CreditCard,
  Mail,
  TriangleAlert,
  Webhook,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import DataTable, { type DataTableColumn } from "@/components/ui/data-table";
import { ButtonLink } from "@/components/ui/button-link";
import StatBlock from "@/components/ui/stat-block";
import {
  AdminActorLine,
  AdminErrorState,
  AdminPageHeader,
  AdminPageSkeleton,
  AdminRefreshButton,
  AdminSectionCard,
  AdminTableSkeleton,
  AdminTenantSummary,
  AlertSeverityBadge,
  WebhookOutcomeBadge,
} from "@/features/admin/components";
import { useAdminOverview, useAdminQueryGuard } from "@/features/admin/api";
import {
  ADMIN_SUBSCRIPTION_STATUSES,
  SUBSCRIPTION_STATUS_LABELS,
  WEBHOOK_OUTCOMES,
} from "@/lib/admin";
import { formatDateTime } from "@/lib/utils";
import type { AdminAuditItem } from "@/types";

const ACTIVITY_COLUMNS: DataTableColumn<AdminAuditItem>[] = [
  {
    id: "event",
    header: "Event",
    cell: ({ row }) => (
      <div className="flex min-w-52 max-w-md flex-col">
        <span className="text-body font-medium text-foreground">
          {row.original.summary}
        </span>
        <span className="truncate font-mono text-micro text-muted-foreground">
          {row.original.action}
        </span>
      </div>
    ),
  },
  {
    id: "actor",
    header: "Actor",
    cell: ({ row }) => <AdminActorLine item={row.original} />,
  },
  {
    id: "business",
    header: "Business",
    cell: ({ row }) => <AdminTenantSummary tenant={row.original.tenant} />,
  },
  {
    id: "when",
    header: () => <span className="block text-right">When</span>,
    cell: ({ row }) => (
      <span className="block whitespace-nowrap text-right text-caption text-muted-foreground">
        {formatDateTime(row.original.createdAt)}
      </span>
    ),
  },
];

function ActivityCard({ item }: { item: AdminAuditItem }) {
  return (
    <div className="space-y-2 rounded-2xl border border-border-soft bg-card p-4">
      <p className="text-body font-semibold text-foreground">
        {item.summary}
      </p>
      <AdminActorLine item={item} />
      <div className="flex items-center justify-between gap-3">
        <AdminTenantSummary tenant={item.tenant} />
        <span className="shrink-0 text-micro text-muted-foreground">
          {formatDateTime(item.createdAt)}
        </span>
      </div>
    </div>
  );
}

const StatRow = ({
  label,
  value,
  tone = "text-foreground",
}: {
  label: string;
  value: string | number;
  tone?: string;
}) => (
  <div className="flex items-center justify-between gap-3 py-2">
    <span className="text-body text-muted-foreground">{label}</span>
    <span className={`text-body font-semibold tabular-nums ${tone}`}>
      {value}
    </span>
  </div>
);

export default function AdminOverviewPage() {
  const overviewQuery = useAdminOverview();
  useAdminQueryGuard(overviewQuery.error);
  const data = overviewQuery.data;

  const header = (
    <AdminPageHeader
      actions={
        <AdminRefreshButton
          loading={overviewQuery.isFetching}
          onClick={() => void overviewQuery.refetch()}
        />
      }
      description={
        data
          ? `Local platform snapshot generated ${formatDateTime(data.generatedAt)}. No live provider calls.`
          : "Business counts, subscriptions, webhook health, email queue health and alerts."
      }
      title="Overview"
    />
  );

  if (overviewQuery.isPending) {
    return (
      <div className="space-y-6">
        {header}
        <AdminPageSkeleton />
      </div>
    );
  }

  if (overviewQuery.isError && !data) {
    return (
      <div className="space-y-6">
        {header}
        <AdminErrorState
          message={
            overviewQuery.error instanceof Error
              ? overviewQuery.error.message
              : "Check your connection and try again."
          }
          onRetry={() => void overviewQuery.refetch()}
        />
      </div>
    );
  }

  if (!data) return null;

  const attentionJobs = data.crons.staleJobs + data.crons.errorJobs;

  return (
    <div className="space-y-6">
      {header}

      <section aria-label="Business counts" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatBlockCard
          hint={`${data.businesses.active} active businesses`}
          icon={Building2}
          label="Total businesses"
          tone="brand"
          value={data.businesses.total}
        />
        <StatBlockCard
          hint="Can sign in and trade normally"
          icon={CircleCheck}
          label="Active"
          tone="healthy"
          value={data.businesses.active}
        />
        <StatBlockCard
          hint="Full account and access block"
          icon={Ban}
          label="Suspended"
          tone={data.businesses.suspended > 0 ? "negative" : "neutral"}
          value={data.businesses.suspended}
        />
        <StatBlockCard
          hint="Online checkout paused only"
          icon={CreditCard}
          label="Payments paused"
          tone={data.businesses.paymentsPaused > 0 ? "low" : "neutral"}
          value={data.businesses.paymentsPaused}
        />
      </section>

      <section
        aria-label="Subscriptions, payments and platform health"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatBlockCard
          hint="Businesses with a subscription record"
          icon={CreditCard}
          label="Subscriptions"
          value={data.subscriptions.total}
        />
        <StatBlockCard
          hint="Renewal failed and needs attention"
          icon={TriangleAlert}
          label="Past due"
          tone={data.subscriptions.pastDue > 0 ? "low" : "neutral"}
          value={data.subscriptions.pastDue}
        />
        <StatBlockCard
          hint="Status disagrees with billing period"
          icon={Clock}
          label="Status drift"
          tone={data.subscriptions.drift > 0 ? "low" : "neutral"}
          value={data.subscriptions.drift}
        />
        <StatBlockCard
          hint="Pending payments older than expected"
          icon={Clock}
          label="Stale pending payments"
          tone={data.stalePendingPayments > 0 ? "low" : "neutral"}
          value={data.stalePendingPayments}
        />
      </section>

      <section
        aria-label="Webhook, email and cron health"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatBlockCard
          hint={`Last ${data.webhooks.windowHours}h · ${data.webhooks.byOutcome.error} errors, ${data.webhooks.byOutcome.mismatch} mismatches`}
          icon={Webhook}
          label={`Webhook deliveries (${data.webhooks.windowHours}h)`}
          tone={data.webhooks.byOutcome.error > 0 ? "negative" : "neutral"}
          value={data.webhooks.total}
        />
        <StatBlockCard
          hint={`${data.email.sending} sending, ${data.email.oldestQueuedAt ? `oldest queued ${formatDateTime(data.email.oldestQueuedAt)}` : "nothing queued"}`}
          icon={Mail}
          label="Email queue"
          tone={data.email.queued > 0 ? "low" : "neutral"}
          value={data.email.queued}
        />
        <StatBlockCard
          hint={`${data.email.retryingFailed} still retrying`}
          icon={TriangleAlert}
          label="Dead email failures"
          tone={data.email.deadFailed > 0 ? "negative" : "neutral"}
          value={data.email.deadFailed}
        />
        <StatBlockCard
          hint={`${data.crons.staleJobs} stale · ${data.crons.errorJobs} errored`}
          icon={Activity}
          label="Cron jobs needing attention"
          tone={attentionJobs > 0 ? "low" : "neutral"}
          value={attentionJobs}
        />
      </section>

      <AdminSectionCard
        action={
          <Badge
            className="h-6 rounded-full px-2.5 text-micro font-semibold"
            variant="outline"
          >
            {data.alerts.length}{" "}
            {data.alerts.length === 1 ? "alert" : "alerts"}
          </Badge>
        }
        description="Prioritised signals from local records. No providers were called."
        title="Priority alerts"
      >
        {data.alerts.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl border border-border-soft bg-surface-subtle/60 px-4 py-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-status-healthy-bg text-status-healthy">
              <CircleCheck aria-hidden="true" className="size-5" />
            </span>
            <div>
              <p className="text-body font-semibold text-foreground">
                Nothing needs attention right now
              </p>
              <p className="text-caption text-muted-foreground">
                Webhooks, email, cron jobs, subscriptions and pending payments
                are all inside their expected thresholds.
              </p>
            </div>
          </div>
        ) : (
          <ul className="space-y-3">
            {data.alerts.map((alert) => (
              <li
                className="flex flex-col gap-2 rounded-xl border border-border-soft bg-background p-4 sm:flex-row sm:items-start sm:justify-between"
                key={alert.code}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <AlertSeverityBadge severity={alert.severity} />
                  <div className="min-w-0">
                    <p className="text-body font-semibold text-foreground">
                      {alert.title}
                    </p>
                    <p className="mt-0.5 text-caption leading-5 text-muted-foreground">
                      {alert.message}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 self-start rounded-full bg-surface-subtle px-2.5 py-1 text-micro font-semibold tabular-nums text-muted-foreground">
                  {alert.count}
                </span>
              </li>
            ))}
          </ul>
        )}
      </AdminSectionCard>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <AdminSectionCard
          description="Current records grouped by stored subscription status."
          title="Subscription mix"
        >
          <div className="divide-y divide-border-soft">
            {ADMIN_SUBSCRIPTION_STATUSES.map((status) => (
              <StatRow
                key={status}
                label={SUBSCRIPTION_STATUS_LABELS[status]}
                value={data.subscriptions.byStatus[status]}
              />
            ))}
          </div>
        </AdminSectionCard>

        <AdminSectionCard
          description={`Last receipt: ${
            data.webhooks.lastReceivedAt
              ? formatDateTime(data.webhooks.lastReceivedAt)
              : "never"
          }`}
          title={`Webhook outcomes (last ${data.webhooks.windowHours}h)`}
        >
          <div className="divide-y divide-border-soft">
            {WEBHOOK_OUTCOMES.map((outcome) => (
              <div
                className="flex items-center justify-between gap-3 py-2"
                key={outcome}
              >
                <WebhookOutcomeBadge outcome={outcome} />
                <span className="text-body font-semibold tabular-nums text-foreground">
                  {data.webhooks.byOutcome[outcome]}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-border-soft pt-3">
            <span className="text-caption text-muted-foreground">
              Oldest queued email
            </span>
            <span className="text-caption font-medium text-foreground">
              {data.email.oldestQueuedAt
                ? formatDateTime(data.email.oldestQueuedAt)
                : "None"}
            </span>
          </div>
        </AdminSectionCard>
      </div>

      <AdminSectionCard
        action={
          <ButtonLink className="h-11 rounded-full" to="/admin/audit" variant="outline">
            Open full audit
          </ButtonLink>
        }
        description="The latest 10 actions taken by Ownashop staff."
        title="Recent admin activity"
      >
        {overviewQuery.isFetching && !data ? (
          <AdminTableSkeleton rows={4} />
        ) : (
          <DataTable
            columns={ACTIVITY_COLUMNS}
            data={data.recentAdminActivity}
            emptyMessage="No admin activity recorded yet."
            getRowId={(row) => row.id}
            renderMobileCard={(item) => <ActivityCard item={item} />}
          />
        )}
      </AdminSectionCard>

      <p className="text-caption text-muted-foreground">
        Looking for a specific business?{" "}
        <Link
          className="font-medium text-foreground underline underline-offset-4"
          to="/admin/businesses"
        >
          Search the business directory
        </Link>
        .
      </p>
    </div>
  );
}

function StatBlockCard({
  label,
  value,
  hint,
  tone = "neutral",
  icon,
}: {
  label: string;
  value: string | number;
  hint: string;
  tone?: "neutral" | "brand" | "healthy" | "low" | "warm" | "negative";
  icon: React.ComponentProps<typeof StatBlock>["icon"];
}) {
  return (
    <StatBlock hint={hint} icon={icon} label={label} tone={tone} value={value} />
  );
}
