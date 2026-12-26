import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildAdminAlerts,
  CRON_STALE_MINUTES,
  EMAIL_BACKLOG_MINUTES,
  emptySubscriptionStatusCounts,
  emptyWebhookOutcomeCounts,
  isCronStale,
  isSubscriptionDrifted,
  STALE_PENDING_PAYMENT_MINUTES,
  WEBHOOK_SILENCE_HOURS,
  type AdminAlertSnapshot,
} from "./admin-alerts.js";
import { CRON_JOBS } from "../models/cron-heartbeat.model.js";

const now = new Date("2026-03-10T12:00:00.000Z");

const baseSnapshot = (
  overrides: Partial<AdminAlertSnapshot> = {},
): AdminAlertSnapshot => ({
  businesses: { suspended: 0 },
  subscriptions: {
    byStatus: emptySubscriptionStatusCounts(),
    drift: 0,
  },
  webhooks: {
    byOutcome: emptyWebhookOutcomeCounts(),
    lastReceivedAt: now,
  },
  email: {
    queued: 0,
    retryingFailed: 0,
    deadFailed: 0,
    oldestQueuedAt: null,
  },
  crons: { attentionJobs: 0 },
  stalePendingPayments: 0,
  ...overrides,
});

test("subscription drift compares local status with local period dates", () => {
  const future = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const past = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  assert.equal(
    isSubscriptionDrifted({ status: "active", currentPeriodEnd: future }, now),
    false,
  );
  assert.equal(
    isSubscriptionDrifted({ status: "active", currentPeriodEnd: past }, now),
    true,
  );
  assert.equal(isSubscriptionDrifted({ status: "active" }, now), true);
  assert.equal(
    isSubscriptionDrifted(
      { status: "non_renewing", currentPeriodEnd: past },
      now,
    ),
    true,
  );
  assert.equal(
    isSubscriptionDrifted({ status: "trialing", trialEndsAt: future }, now),
    false,
  );
  assert.equal(
    isSubscriptionDrifted({ status: "trialing", trialEndsAt: past }, now),
    true,
  );
  assert.equal(isSubscriptionDrifted({ status: "trialing" }, now), true);
  assert.equal(
    isSubscriptionDrifted({ status: "expired", currentPeriodEnd: future }, now),
    true,
  );
  assert.equal(
    isSubscriptionDrifted({ status: "expired", currentPeriodEnd: past }, now),
    false,
  );
  assert.equal(
    isSubscriptionDrifted({ status: "pending", currentPeriodEnd: past }, now),
    false,
  );
  assert.equal(
    isSubscriptionDrifted({ status: "past_due", currentPeriodEnd: past }, now),
    false,
  );
});

test("a healthy snapshot produces no alerts", () => {
  assert.deepEqual(buildAdminAlerts(baseSnapshot(), now), []);
});

test("every alert rule fires with the expected code, count and severity", () => {
  const lastReceivedAt = new Date(
    now.getTime() - (WEBHOOK_SILENCE_HOURS + 1) * 60 * 60 * 1000,
  );
  const oldestQueuedAt = new Date(
    now.getTime() - (EMAIL_BACKLOG_MINUTES + 1) * 60 * 1000,
  );
  const byStatus = emptySubscriptionStatusCounts();
  byStatus.active = 2;
  byStatus.past_due = 1;
  byStatus.trialing = 1;
  const byOutcome = emptyWebhookOutcomeCounts();
  byOutcome.error = 2;
  byOutcome.mismatch = 1;

  const alerts = buildAdminAlerts(
    baseSnapshot({
      businesses: { suspended: 1 },
      subscriptions: { byStatus, drift: 3 },
      webhooks: { byOutcome, lastReceivedAt },
      email: {
        queued: 1,
        retryingFailed: 2,
        deadFailed: 1,
        oldestQueuedAt,
      },
      crons: { attentionJobs: 2 },
      stalePendingPayments: 4,
    }),
    now,
  );

  const byCode = new Map(alerts.map((alert) => [alert.code, alert]));
  assert.equal(byCode.get("webhook_errors")?.severity, "high");
  assert.equal(byCode.get("webhook_errors")?.count, 2);
  assert.equal(byCode.get("webhook_mismatches")?.severity, "high");
  assert.equal(byCode.get("webhook_mismatches")?.count, 1);
  assert.equal(byCode.get("webhook_silence")?.severity, "medium");
  assert.equal(byCode.get("webhook_silence")?.count, 4);
  assert.equal(byCode.get("subscription_past_due")?.severity, "high");
  assert.equal(byCode.get("subscription_past_due")?.count, 1);
  assert.equal(byCode.get("subscription_drift")?.severity, "high");
  assert.equal(byCode.get("subscription_drift")?.count, 3);
  assert.equal(byCode.get("stale_pending_payments")?.severity, "medium");
  assert.equal(byCode.get("stale_pending_payments")?.count, 4);
  assert.equal(byCode.get("email_dead_failures")?.severity, "high");
  assert.equal(byCode.get("email_dead_failures")?.count, 1);
  assert.equal(byCode.get("email_backlog")?.severity, "medium");
  assert.equal(byCode.get("email_backlog")?.count, 3);
  assert.equal(byCode.get("cron_stale")?.severity, "medium");
  assert.equal(byCode.get("cron_stale")?.count, 2);
  assert.equal(byCode.get("businesses_suspended")?.severity, "low");
  assert.equal(byCode.get("businesses_suspended")?.count, 1);

  // High severity comes before medium, which comes before low.
  const rank = { high: 0, medium: 1, low: 2 } as const;
  for (let index = 1; index < alerts.length; index += 1) {
    assert.ok(
      rank[alerts[index - 1].severity] <= rank[alerts[index].severity],
      "alerts must be sorted by severity",
    );
  }
});

test("webhook silence only alerts when actionable subscriptions exist", () => {
  const silent = baseSnapshot({
    webhooks: {
      byOutcome: emptyWebhookOutcomeCounts(),
      lastReceivedAt: null,
    },
  });
  assert.deepEqual(buildAdminAlerts(silent, now), []);

  const byStatus = emptySubscriptionStatusCounts();
  byStatus.active = 1;
  const alerts = buildAdminAlerts(
    baseSnapshot({
      subscriptions: { byStatus, drift: 0 },
      webhooks: {
        byOutcome: emptyWebhookOutcomeCounts(),
        lastReceivedAt: null,
      },
    }),
    now,
  );
  assert.equal(
    alerts.some((alert) => alert.code === "webhook_silence"),
    true,
  );
});

test("recent webhooks and young queues do not trigger silence or backlog", () => {
  const byStatus = emptySubscriptionStatusCounts();
  byStatus.active = 1;
  const alerts = buildAdminAlerts(
    baseSnapshot({
      subscriptions: { byStatus, drift: 0 },
      email: {
        queued: 3,
        retryingFailed: 1,
        deadFailed: 0,
        oldestQueuedAt: new Date(now.getTime() - 60 * 1000),
      },
    }),
    now,
  );
  assert.deepEqual(alerts, []);
});

test("cron staleness uses each job's own threshold", () => {
  assert.deepEqual(CRON_JOBS, [
    "email",
    "subscriptions",
    "uploads",
    "low-stock",
    "notifications",
  ]);
  assert.equal(isCronStale("email", null, now), true);
  assert.equal(isCronStale("email", now, now), false);
  const threshold = CRON_STALE_MINUTES.email;
  assert.equal(
    isCronStale(
      "email",
      new Date(now.getTime() - threshold * 60 * 1000),
      now,
    ),
    false,
  );
  assert.equal(
    isCronStale(
      "email",
      new Date(now.getTime() - (threshold + 1) * 60 * 1000),
      now,
    ),
    true,
  );
});

test("status count helpers include every key at zero", () => {
  assert.deepEqual(Object.keys(emptyWebhookOutcomeCounts()).sort(), [
    "applied",
    "duplicate",
    "error",
    "ignored",
    "mismatch",
  ]);
  const statuses = emptySubscriptionStatusCounts();
  assert.equal(statuses.pending, 0);
  assert.equal(statuses.trialing, 0);
  assert.equal(statuses.active, 0);
  assert.equal(statuses.past_due, 0);
  assert.equal(statuses.non_renewing, 0);
  assert.equal(statuses.expired, 0);
  assert.equal(STALE_PENDING_PAYMENT_MINUTES, 30);
});
