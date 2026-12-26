import { Activity, Clock, Mail, Webhook } from "lucide-react";
import StatBlock from "@/components/ui/stat-block";
import {
  AdminErrorState,
  AdminPageHeader,
  AdminPageSkeleton,
  AdminRefreshButton,
  AdminSectionCard,
  FlagBadge,
  WebhookOutcomeBadge,
} from "@/features/admin/components";
import { useAdminOperations, useAdminQueryGuard } from "@/features/admin/api";
import WebhookEventsPanel from "@/features/admin/webhook-events-panel";
import {
  WEBHOOK_OUTCOMES,
  WEBHOOK_OUTCOME_LABELS,
  formatDurationMs,
} from "@/lib/admin";
import { formatDateTime } from "@/lib/utils";
import type { AdminOperationsBody } from "@/types";

const INTEGRATION_LABELS: Array<{
  key: keyof AdminOperationsBody["integrations"];
  label: string;
}> = [
  { key: "paystack", label: "Paystack payments" },
  { key: "paystackPlans", label: "Paystack plan codes" },
  { key: "brevo", label: "Brevo email" },
  { key: "qstash", label: "QStash workflows" },
  { key: "upstashRedis", label: "Upstash Redis cache & rate limits" },
  { key: "upstashVector", label: "Upstash Vector" },
  { key: "cloudinary", label: "Cloudinary uploads" },
  { key: "googleOAuth", label: "Google sign-in" },
  { key: "posthog", label: "PostHog analytics" },
  { key: "sentry", label: "Sentry error monitoring" },
];

const STATUS_PILLS: Record<string, string> = {
  ok: "bg-status-healthy-bg text-status-healthy",
  error: "bg-status-out-bg text-status-out",
  never: "bg-surface-subtle text-muted-foreground",
  stale: "bg-status-low-bg text-status-low",
};

function Pill({
  tone,
  children,
}: {
  tone: keyof typeof STATUS_PILLS;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex h-6 items-center rounded-full px-2.5 text-micro font-semibold ${STATUS_PILLS[tone]}`}
    >
      {children}
    </span>
  );
}

export default function AdminOperationsPage() {
  const operationsQuery = useAdminOperations();
  useAdminQueryGuard(operationsQuery.error);
  const data = operationsQuery.data;

  const header = (
    <AdminPageHeader
      actions={
        <AdminRefreshButton
          loading={operationsQuery.isFetching}
          onClick={() => void operationsQuery.refetch()}
        />
      }
      description={
        data
          ? `Health snapshot generated ${formatDateTime(data.generatedAt)}. Configuration is shown as booleans only - no provider is called and no secret is read into the response.`
          : "Integrations, cron heartbeats, email queue health and webhook deliveries from local records."
      }
      title="Operations"
    />
  );

  if (operationsQuery.isPending) {
    return (
      <div className="space-y-6">
        {header}
        <AdminPageSkeleton />
      </div>
    );
  }

  if (operationsQuery.isError && !data) {
    return (
      <div className="space-y-6">
        {header}
        <AdminErrorState
          message={
            operationsQuery.error instanceof Error
              ? operationsQuery.error.message
              : "Operations health could not be loaded."
          }
          onRetry={() => void operationsQuery.refetch()}
          title="Could not load operations health"
        />
      </div>
    );
  }

  if (!data) return null;

  const configuredCount = Object.values(data.integrations).filter(Boolean).length;
  const totalIntegrations = INTEGRATION_LABELS.length;
  const attentionCrons = data.crons.filter(
    (cron) => cron.stale || cron.status === "error",
  ).length;
  const healthyCrons = data.crons.length - attentionCrons;

  return (
    <div className="space-y-6">
      {header}

      <section
        aria-label="Operations summary"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatBlock
          hint={`${totalIntegrations - configuredCount} not configured`}
          icon={Activity}
          label="Integrations configured"
          value={`${configuredCount}/${totalIntegrations}`}
        />
        <StatBlock
          hint={`${data.crons.filter((cron) => cron.stale).length} stale · ${data.crons.filter((cron) => cron.status === "error").length} errored`}
          icon={Clock}
          label="Cron jobs healthy"
          tone={attentionCrons > 0 ? "low" : "healthy"}
          value={`${healthyCrons}/${data.crons.length}`}
        />
        <StatBlock
          hint={`${data.email.counts.deadFailed} dead · ${data.email.counts.retryingFailed} retrying`}
          icon={Mail}
          label="Emails queued"
          tone={data.email.counts.deadFailed > 0 ? "negative" : "neutral"}
          value={data.email.counts.queued}
        />
        <StatBlock
          hint={`${data.webhooks.byOutcome.error} errors · ${data.webhooks.byOutcome.mismatch} mismatches`}
          icon={Webhook}
          label={`Webhooks (last ${data.webhooks.windowHours}h)`}
          tone={data.webhooks.byOutcome.error > 0 ? "negative" : "neutral"}
          value={data.webhooks.total}
        />
      </section>

      <AdminSectionCard
        description="Presence of each configuration is reported as Configured or Not configured. Values are never returned."
        title="Integrations"
      >
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {INTEGRATION_LABELS.map(({ key, label }) => (
            <li
              className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-border-soft bg-background px-3 py-2"
              key={key}
            >
              <span className="text-body text-foreground">{label}</span>
              <FlagBadge
                active={data.integrations[key]}
                activeLabel="Configured"
                inactiveLabel="Not configured"
              />
            </li>
          ))}
        </ul>
      </AdminSectionCard>

      <AdminSectionCard
        description="One heartbeat per scheduled job. Stale thresholds are computed from the last run time."
        title="Cron heartbeats"
      >
        <div className="space-y-3">
          {data.crons.map((cron) => {
            const summary =
              cron.summary && Object.keys(cron.summary).length > 0
                ? Object.entries(cron.summary)
                    .map(([key, value]) => `${key}: ${value}`)
                    .join(" · ")
                : "—";
            return (
              <article
                className="rounded-xl border border-border-soft bg-background p-4"
                key={cron.job}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-body font-semibold text-foreground">
                      {cron.label}
                    </p>
                    <p className="font-mono text-micro text-muted-foreground">
                      {cron.job}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Pill
                      tone={
                        cron.status === "ok"
                          ? "ok"
                          : cron.status === "error"
                            ? "error"
                            : "never"
                      }
                    >
                      {cron.status === "ok"
                        ? "Last run ok"
                        : cron.status === "error"
                          ? "Last run errored"
                          : "Never run"}
                    </Pill>
                    {cron.stale && <Pill tone="stale">Stale</Pill>}
                  </div>
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-3 text-caption sm:grid-cols-4">
                  <div>
                    <dt className="text-muted-foreground">Last run</dt>
                    <dd className="mt-0.5 font-medium text-foreground">
                      {cron.lastRunAt
                        ? formatDateTime(cron.lastRunAt)
                        : "Never"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Duration</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-foreground">
                      {formatDurationMs(cron.durationMs)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Stale after</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-foreground">
                      {cron.staleAfterMinutes} min
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Summary</dt>
                    <dd className="mt-0.5 break-words font-medium text-foreground">
                      {summary}
                    </dd>
                  </div>
                </dl>

                {cron.error && (
                  <p
                    className="mt-3 rounded-lg bg-status-out-bg px-3 py-2 text-caption text-status-out"
                    role="alert"
                  >
                    {cron.error}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      </AdminSectionCard>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <AdminSectionCard
          description="Queue state and recent failures. Recipients, subjects and bodies are never exposed."
          title="Email queue"
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Queued", value: data.email.counts.queued },
              { label: "Sending", value: data.email.counts.sending },
              {
                label: "Retrying failed",
                value: data.email.counts.retryingFailed,
              },
              { label: "Dead failed", value: data.email.counts.deadFailed },
            ].map((item) => (
              <div
                className="rounded-xl border border-border-soft bg-background p-3"
                key={item.label}
              >
                <p className="text-caption text-muted-foreground">
                  {item.label}
                </p>
                <p className="mt-1 font-heading text-title font-bold tabular-nums text-foreground">
                  {item.value}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-caption text-muted-foreground">
            Oldest queued email:{" "}
            <span className="font-medium text-foreground">
              {data.email.oldestQueuedAt
                ? formatDateTime(data.email.oldestQueuedAt)
                : "None"}
            </span>
          </p>

          <div className="mt-4 border-t border-border-soft pt-4">
            <h3 className="text-caption font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Recent failures
            </h3>
            {data.email.recentFailures.length === 0 ? (
              <p className="mt-2 text-body text-muted-foreground">
                No failed email deliveries.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-border-soft">
                {data.email.recentFailures.map((failure) => (
                  <li className="py-2.5 first:pt-0 last:pb-0" key={failure.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-micro text-muted-foreground">
                        {failure.id}
                      </span>
                      <span className="text-caption text-muted-foreground">
                        Attempt {failure.retryCount}/{failure.maxRetries}
                      </span>
                    </div>
                    <p className="mt-1 break-words text-caption text-foreground">
                      {failure.lastError ?? "No error detail recorded"}
                    </p>
                    <p className="mt-0.5 text-micro text-muted-foreground">
                      {failure.failedAt
                        ? `Failed ${formatDateTime(failure.failedAt)}`
                        : `Queued ${formatDateTime(failure.queuedAt)}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </AdminSectionCard>

        <AdminSectionCard
          description={`Outcome totals for deliveries received in the last ${data.webhooks.windowHours} hours.`}
          title="Webhook health"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {WEBHOOK_OUTCOMES.map((outcome) => (
              <div
                className="flex items-center justify-between gap-2 rounded-xl border border-border-soft bg-background px-3 py-2"
                key={outcome}
              >
                <WebhookOutcomeBadge outcome={outcome} />
                <span className="text-body font-semibold tabular-nums text-foreground">
                  {data.webhooks.byOutcome[outcome]}
                </span>
                <span className="sr-only">
                  {WEBHOOK_OUTCOME_LABELS[outcome]}
                </span>
              </div>
            ))}
          </div>
          <dl className="mt-4 divide-y divide-border-soft border-t border-border-soft">
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-caption text-muted-foreground">
                Total in window
              </dt>
              <dd className="text-body font-semibold tabular-nums text-foreground">
                {data.webhooks.total}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-caption text-muted-foreground">
                Last delivery received
              </dt>
              <dd className="text-body font-medium text-foreground">
                {data.webhooks.lastReceivedAt
                  ? formatDateTime(data.webhooks.lastReceivedAt)
                  : "Never"}
              </dd>
            </div>
          </dl>
        </AdminSectionCard>
      </div>

      <WebhookEventsPanel
        dedicatedHref="/admin/webhook-events"
        description="Filterable delivery log. Filters and pagination live in the URL."
        title="Webhook delivery events"
      />
    </div>
  );
}
