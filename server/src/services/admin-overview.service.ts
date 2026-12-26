import tenantModel from "../models/tenant.model.js";
import Subscription from "../models/subscription.model.js";
import Payment from "../models/payment.model.js";
import {
  buildAdminAlerts,
  emptySubscriptionStatusCounts,
  isSubscriptionDrifted,
  STALE_PENDING_PAYMENT_MINUTES,
} from "../libs/admin-alerts.js";
import { listRecentAdminActivity } from "./audit.service.js";
import {
  getCronHealth,
  getEmailHealth,
  getWebhookSummary,
} from "./admin-operations.service.js";

/**
 * Pure DB aggregates for the admin overview and operations screens.
 * No provider API calls, no live Paystack queries.
 */
export const getAdminOverview = async (now: Date = new Date()) => {
  const [totalBusinesses, suspendedBusinesses, paymentsPausedBusinesses] =
    await Promise.all([
      tenantModel.countDocuments({}),
      tenantModel.countDocuments({ suspendedAt: { $ne: null } }),
      tenantModel.countDocuments({
        suspendedAt: null,
        paymentsSuspendedAt: { $ne: null },
      }),
    ]);
  const activeBusinesses =
    totalBusinesses - suspendedBusinesses - paymentsPausedBusinesses;

  const [subscriptionStatusRows, driftCandidates] = await Promise.all([
    Subscription.aggregate<{ _id: string; count: number }>([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Subscription.find({
      status: { $in: ["active", "non_renewing", "trialing", "expired"] },
    })
      .select("status currentPeriodEnd trialEndsAt")
      .lean(),
  ]);

  const byStatus = emptySubscriptionStatusCounts();
  let subscriptionTotal = 0;
  for (const row of subscriptionStatusRows) {
    if (row._id in byStatus) {
      byStatus[row._id as keyof typeof byStatus] = row.count;
    }
    subscriptionTotal += row.count;
  }
  const driveDrifted = driftCandidates.filter((subscription) =>
    isSubscriptionDrifted(subscription, now),
  ).length;

  const staleBefore = new Date(
    now.getTime() - STALE_PENDING_PAYMENT_MINUTES * 60 * 1000,
  );
  const [webhooks, email, crons, stalePendingPayments, recentAdminActivity] =
    await Promise.all([
      getWebhookSummary(now),
      getEmailHealth(),
      getCronHealth(now),
      Payment.countDocuments({
        status: "pending",
        createdAt: { $lt: staleBefore },
      }),
      listRecentAdminActivity(10),
    ]);

  const staleJobs = crons.filter((cron) => cron.stale).length;
  const errorJobs = crons.filter((cron) => cron.status === "error").length;

  const alerts = buildAdminAlerts(
    {
      businesses: { suspended: suspendedBusinesses },
      subscriptions: { byStatus, drift: driveDrifted },
      webhooks: {
        byOutcome: webhooks.byOutcome,
        lastReceivedAt: webhooks.lastReceivedAt,
      },
      email: {
        queued: email.counts.queued,
        retryingFailed: email.counts.retryingFailed,
        deadFailed: email.counts.deadFailed,
        oldestQueuedAt: email.oldestQueuedAt,
      },
      crons: {
        attentionJobs: crons.filter(
          (cron) => cron.stale || cron.status === "error",
        ).length,
      },
      stalePendingPayments,
    },
    now,
  );

  return {
    generatedAt: now,
    businesses: {
      total: totalBusinesses,
      active: activeBusinesses,
      suspended: suspendedBusinesses,
      paymentsPaused: paymentsPausedBusinesses,
    },
    subscriptions: {
      total: subscriptionTotal,
      byStatus,
      pastDue: byStatus.past_due,
      drift: driveDrifted,
    },
    webhooks: {
      windowHours: webhooks.windowHours,
      total: webhooks.total,
      byOutcome: webhooks.byOutcome,
      lastReceivedAt: webhooks.lastReceivedAt,
    },
    email: {
      queued: email.counts.queued,
      sending: email.counts.sending,
      retryingFailed: email.counts.retryingFailed,
      deadFailed: email.counts.deadFailed,
      oldestQueuedAt: email.oldestQueuedAt,
    },
    crons: { staleJobs, errorJobs },
    stalePendingPayments,
    alerts,
    recentAdminActivity,
  };
};
