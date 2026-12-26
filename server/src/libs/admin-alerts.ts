import {
  SUBSCRIPTION_STATUSES,
  type SubscriptionStatus,
} from "../types/subscription.js";
import type { WebhookOutcome } from "../models/webhook-event.model.js";
import { CRON_JOBS, type CronJob } from "../models/cron-heartbeat.model.js";

export const WEBHOOK_SILENCE_HOURS = 48;
export const STALE_PENDING_PAYMENT_MINUTES = 30;
export const EMAIL_BACKLOG_MINUTES = 15;

export const CRON_STALE_MINUTES: Record<CronJob, number> = {
  email: 30,
  subscriptions: 180,
  uploads: 1560,
  "low-stock": 1560,
  notifications: 180,
};

export const CRON_LABELS: Record<CronJob, string> = {
  email: "Email queue",
  subscriptions: "Subscriptions",
  uploads: "Uploads",
  "low-stock": "Low stock",
  notifications: "Notifications",
};

export type AdminAlert = {
  code:
    | "webhook_errors"
    | "webhook_mismatches"
    | "webhook_silence"
    | "subscription_past_due"
    | "subscription_drift"
    | "stale_pending_payments"
    | "email_dead_failures"
    | "email_backlog"
    | "cron_stale"
    | "businesses_suspended";
  severity: "high" | "medium" | "low";
  title: string;
  message: string;
  count: number;
};

export type AdminAlertSnapshot = {
  businesses: { suspended: number };
  subscriptions: {
    byStatus: Record<SubscriptionStatus, number>;
    drift: number;
  };
  webhooks: {
    byOutcome: Record<WebhookOutcome, number>;
    lastReceivedAt: Date | null;
  };
  email: {
    queued: number;
    retryingFailed: number;
    deadFailed: number;
    oldestQueuedAt: Date | null;
  };
  crons: { attentionJobs: number };
  stalePendingPayments: number;
};

const SEVERITY_RANK: Record<AdminAlert["severity"], number> = {
  high: 0,
  medium: 1,
  low: 2,
};

/**
 * Subscription drift means local period dates disagree with local status -
 * no provider lookup involved.
 */
export const isSubscriptionDrifted = (
  subscription: {
    status: SubscriptionStatus;
    currentPeriodEnd?: Date | string | null;
    trialEndsAt?: Date | string | null;
  },
  now: Date = new Date(),
): boolean => {
  const currentPeriodEnd = subscription.currentPeriodEnd
    ? new Date(subscription.currentPeriodEnd)
    : null;
  const trialEndsAt = subscription.trialEndsAt
    ? new Date(subscription.trialEndsAt)
    : null;

  switch (subscription.status) {
    case "active":
    case "non_renewing":
      return !currentPeriodEnd || currentPeriodEnd.getTime() <= now.getTime();
    case "trialing":
      return !trialEndsAt || trialEndsAt.getTime() <= now.getTime();
    case "expired":
      return Boolean(
        currentPeriodEnd && currentPeriodEnd.getTime() > now.getTime(),
      );
    case "pending":
    case "past_due":
      return false;
  }
};

/**
 * Pure alert rules. The snapshot contains only counts and dates, so every
 * rule is unit-testable without a database or provider call.
 */
export const buildAdminAlerts = (
  snapshot: AdminAlertSnapshot,
  now: Date = new Date(),
): AdminAlert[] => {
  const alerts: AdminAlert[] = [];

  const webhookErrors = snapshot.webhooks.byOutcome.error;
  if (webhookErrors > 0) {
    alerts.push({
      code: "webhook_errors",
      severity: "high",
      title: "Webhook delivery errors",
      message: `${webhookErrors} webhook deliver${webhookErrors === 1 ? "y" : "ies"} failed in the last 24 hours.`,
      count: webhookErrors,
    });
  }

  const webhookMismatches = snapshot.webhooks.byOutcome.mismatch;
  if (webhookMismatches > 0) {
    alerts.push({
      code: "webhook_mismatches",
      severity: "high",
      title: "Webhook mismatches",
      message: `${webhookMismatches} webhook deliver${webhookMismatches === 1 ? "y" : "ies"} did not match local records in the last 24 hours.`,
      count: webhookMismatches,
    });
  }

  const actionableSubscriptions =
    (snapshot.subscriptions.byStatus.trialing ?? 0) +
    (snapshot.subscriptions.byStatus.active ?? 0) +
    (snapshot.subscriptions.byStatus.past_due ?? 0);
  const silenceCutoff = now.getTime() - WEBHOOK_SILENCE_HOURS * 60 * 60 * 1000;
  const lastReceived = snapshot.webhooks.lastReceivedAt
    ? new Date(snapshot.webhooks.lastReceivedAt).getTime()
    : null;
  if (
    actionableSubscriptions > 0 &&
    (lastReceived === null || lastReceived < silenceCutoff)
  ) {
    alerts.push({
      code: "webhook_silence",
      severity: "medium",
      title: "No recent webhooks",
      message: `No webhook has been received in over ${WEBHOOK_SILENCE_HOURS} hours while ${actionableSubscriptions} subscription${actionableSubscriptions === 1 ? "" : "s"} remain active.`,
      count: actionableSubscriptions,
    });
  }

  const pastDue = snapshot.subscriptions.byStatus.past_due ?? 0;
  if (pastDue > 0) {
    alerts.push({
      code: "subscription_past_due",
      severity: "high",
      title: "Past-due subscriptions",
      message: `${pastDue} subscription${pastDue === 1 ? " is" : "s are"} past due.`,
      count: pastDue,
    });
  }

  if (snapshot.subscriptions.drift > 0) {
    alerts.push({
      code: "subscription_drift",
      severity: "high",
      title: "Subscription status drift",
      message: `${snapshot.subscriptions.drift} subscription${snapshot.subscriptions.drift === 1 ? "" : "s"} need reconciliation with their local period dates.`,
      count: snapshot.subscriptions.drift,
    });
  }

  if (snapshot.stalePendingPayments > 0) {
    alerts.push({
      code: "stale_pending_payments",
      severity: "medium",
      title: "Stale pending payments",
      message: `${snapshot.stalePendingPayments} invoice payment${snapshot.stalePendingPayments === 1 ? " has" : "s have"} been pending for over ${STALE_PENDING_PAYMENT_MINUTES} minutes.`,
      count: snapshot.stalePendingPayments,
    });
  }

  if (snapshot.email.deadFailed > 0) {
    alerts.push({
      code: "email_dead_failures",
      severity: "high",
      title: "Email delivery failures",
      message: `${snapshot.email.deadFailed} email${snapshot.email.deadFailed === 1 ? "" : "s"} permanently failed after all retries.`,
      count: snapshot.email.deadFailed,
    });
  }

  const pendingEmails = snapshot.email.queued + snapshot.email.retryingFailed;
  const backlogCutoff = now.getTime() - EMAIL_BACKLOG_MINUTES * 60 * 1000;
  const oldestQueued = snapshot.email.oldestQueuedAt
    ? new Date(snapshot.email.oldestQueuedAt).getTime()
    : null;
  if (pendingEmails > 0 && oldestQueued !== null && oldestQueued < backlogCutoff) {
    alerts.push({
      code: "email_backlog",
      severity: "medium",
      title: "Email backlog",
      message: `${pendingEmails} email${pendingEmails === 1 ? " has" : "s have"} been queued or retrying for over ${EMAIL_BACKLOG_MINUTES} minutes.`,
      count: pendingEmails,
    });
  }

  if (snapshot.crons.attentionJobs > 0) {
    alerts.push({
      code: "cron_stale",
      severity: "medium",
      title: "Stale scheduled jobs",
      message: `${snapshot.crons.attentionJobs} scheduled job${snapshot.crons.attentionJobs === 1 ? " is" : "s are"} missing heartbeats or reporting errors.`,
      count: snapshot.crons.attentionJobs,
    });
  }

  if (snapshot.businesses.suspended > 0) {
    alerts.push({
      code: "businesses_suspended",
      severity: "low",
      title: "Suspended businesses",
      message: `${snapshot.businesses.suspended} business${snapshot.businesses.suspended === 1 ? " is" : "es are"} currently suspended.`,
      count: snapshot.businesses.suspended,
    });
  }

  return alerts.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.code.localeCompare(b.code),
  );
};

export const emptySubscriptionStatusCounts = (): Record<
  SubscriptionStatus,
  number
> => {
  const counts = {} as Record<SubscriptionStatus, number>;
  for (const status of SUBSCRIPTION_STATUSES) counts[status] = 0;
  return counts;
};

export const emptyWebhookOutcomeCounts = (): Record<WebhookOutcome, number> => ({
  applied: 0,
  duplicate: 0,
  ignored: 0,
  mismatch: 0,
  error: 0,
});

export const isCronStale = (
  job: CronJob,
  lastRunAt: Date | null,
  now: Date = new Date(),
): boolean => {
  if (!lastRunAt) return true;
  const ageMs = now.getTime() - new Date(lastRunAt).getTime();
  return ageMs > CRON_STALE_MINUTES[job] * 60 * 1000;
};

export { CRON_JOBS };
