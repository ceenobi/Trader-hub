import { Types } from "mongoose";
import { getTrialEndsAt } from "../libs/trial.js";
import subscriptionModel from "../models/subscription.model.js";
import subscriptionPaymentModel from "../models/subscription-payment.model.js";
import tenantModel from "../models/tenant.model.js";
import type { AdminSupportResult } from "../types/admin-support.js";
import type { SubscriptionStatus } from "../types/subscription.js";
import { recordAudit } from "./audit.service.js";
import {
  normalizeRequiredControlReason,
  SUSPENSION_REASON_MESSAGE,
  type SuspensionActor,
} from "./tenant-suspension.service.js";

const auditActorFields = (actor: SuspensionActor) => ({
  ...(actor.ip && { ip: actor.ip }),
  ...(actor.userAgent && { userAgent: actor.userAgent }),
});

const notFoundBusiness = {
  success: false as const,
  status: 404 as const,
  message: "Business not found.",
};

const notFoundSubscription = {
  success: false as const,
  status: 404 as const,
  message: "Subscription not found.",
};

type LoadedSubscription = {
  _id: Types.ObjectId;
  tenant: Types.ObjectId;
  status: SubscriptionStatus;
  planId: "monthly" | "six-months" | "annual";
  currentPeriodEnd?: Date | null;
  trialStartedAt?: Date | null;
  trialEndsAt?: Date | null;
  willRenew?: boolean | null;
  lastPaymentReference?: string | null;
  cancelledAt?: Date | null;
};

const loadBusinessAndSubscription = async (tenantId: string) => {
  if (!Types.ObjectId.isValid(tenantId)) {
    return { ok: false as const, result: notFoundBusiness };
  }
  const tenantObjectId = new Types.ObjectId(tenantId);
  const [tenant, subscription] = await Promise.all([
    tenantModel.findById(tenantObjectId).select("name").lean(),
    subscriptionModel
      .findOne({ tenant: tenantObjectId })
      .select(
        "tenant status planId currentPeriodEnd trialStartedAt trialEndsAt willRenew lastPaymentReference cancelledAt",
      )
      .lean<LoadedSubscription | null>(),
  ]);
  if (!tenant) {
    return { ok: false as const, result: notFoundBusiness };
  }
  if (!subscription) {
    return { ok: false as const, result: notFoundSubscription };
  }
  return { ok: true as const, tenantName: tenant.name as string, subscription };
};

/**
 * Reconciles a subscription's status with its stored local dates only.
 *
 * Mirrors the expiry sweep and `getTenantSubscription`, and also repairs the
 * inverse drift (an expired row whose paid period or trial is still current)
 * plus a missing trial end derived from `trialStartedAt`. No provider calls.
 */
export const reconcileSubscriptionService = async ({
  tenantId,
  reason,
  actor,
}: {
  tenantId: string;
  reason: string;
  actor: SuspensionActor;
}): Promise<AdminSupportResult> => {
  const trimmed = normalizeRequiredControlReason(reason);
  if (!trimmed) {
    return { success: false, status: 400, message: SUSPENSION_REASON_MESSAGE };
  }
  const loaded = await loadBusinessAndSubscription(tenantId);
  if (!loaded.ok) return loaded.result;
  const { tenantName, subscription } = loaded;

  const now = new Date();
  let nextStatus: SubscriptionStatus = subscription.status;
  let derivedTrialEndsAt: Date | null = null;

  switch (subscription.status) {
    case "trialing": {
      const trialEndsAt =
        subscription.trialEndsAt ??
        (subscription.trialStartedAt
          ? getTrialEndsAt(subscription.trialStartedAt)
          : null);
      if (!subscription.trialEndsAt && trialEndsAt) {
        derivedTrialEndsAt = trialEndsAt;
      }
      nextStatus =
        trialEndsAt && trialEndsAt.getTime() > now.getTime()
          ? "trialing"
          : "expired";
      break;
    }
    case "active":
    case "past_due":
    case "non_renewing":
      nextStatus =
        subscription.currentPeriodEnd &&
        subscription.currentPeriodEnd.getTime() > now.getTime()
          ? subscription.status
          : "expired";
      break;
    case "expired":
      if (
        subscription.currentPeriodEnd &&
        subscription.currentPeriodEnd.getTime() > now.getTime()
      ) {
        nextStatus =
          subscription.willRenew === false ? "non_renewing" : "active";
      } else if (
        subscription.trialEndsAt &&
        subscription.trialEndsAt.getTime() > now.getTime()
      ) {
        nextStatus = "trialing";
      }
      break;
    case "pending":
      nextStatus = "pending";
      break;
  }

  const statusChanged = nextStatus !== subscription.status;
  const trialEndsAtRepaired = Boolean(
    derivedTrialEndsAt && nextStatus === "trialing",
  );
  if (!statusChanged && !trialEndsAtRepaired) {
    return {
      success: true,
      changed: false,
      message: "Subscription status already matches its local dates.",
    };
  }

  const filter: Record<string, unknown> = {
    _id: subscription._id,
    status: subscription.status,
  };
  if (trialEndsAtRepaired) {
    filter.$or = [{ trialEndsAt: { $exists: false } }, { trialEndsAt: null }];
  }
  const $set: Record<string, unknown> = {};
  if (statusChanged) $set.status = nextStatus;
  if (trialEndsAtRepaired && derivedTrialEndsAt) {
    $set.trialEndsAt = derivedTrialEndsAt;
  }

  const claimed = await subscriptionModel.findOneAndUpdate(
    filter,
    { $set },
    { returnDocument: "after" },
  );
  if (!claimed) {
    return {
      success: true,
      changed: false,
      message: "Subscription status already matches its local dates.",
    };
  }

  await recordAudit({
    tenantId: subscription.tenant.toString(),
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "subscription_repaired",
    targetType: "tenant",
    targetId: tenantId,
    summary: statusChanged
      ? `Reconciled subscription for ${tenantName}: ${subscription.status} to ${nextStatus}`
      : `Repaired trial end date for ${tenantName}`,
    metadata: {
      reason: trimmed,
      operation: "reconcile",
      fromStatus: subscription.status,
      toStatus: nextStatus,
      trialEndsAtRepaired,
    },
    ...auditActorFields(actor),
  });

  return {
    success: true,
    changed: true,
    message: statusChanged
      ? `Subscription status updated from ${subscription.status} to ${nextStatus}.`
      : "Trial end date repaired.",
  };
};

/**
 * Restores a subscription's paid state from its latest succeeded local
 * `SubscriptionPayment` whose `periodEnd` still covers now. Uses only local
 * records; never verifies or charges with the provider.
 */
export const applySubscriptionPaymentService = async ({
  tenantId,
  reason,
  actor,
}: {
  tenantId: string;
  reason: string;
  actor: SuspensionActor;
}): Promise<AdminSupportResult> => {
  const trimmed = normalizeRequiredControlReason(reason);
  if (!trimmed) {
    return { success: false, status: 400, message: SUSPENSION_REASON_MESSAGE };
  }
  const loaded = await loadBusinessAndSubscription(tenantId);
  if (!loaded.ok) return loaded.result;
  const { tenantName, subscription } = loaded;

  const now = new Date();
  const payment = await subscriptionPaymentModel
    .findOne({
      tenant: subscription.tenant,
      status: "succeeded",
      periodEnd: { $gt: now },
    })
    .sort({ periodEnd: -1, paidAt: -1, createdAt: -1 })
    .select("reference planId periodEnd")
    .lean();
  if (!payment || !payment.periodEnd) {
    return {
      success: true,
      changed: false,
      message: "No succeeded local payment covers the current period.",
    };
  }

  // Same renewal rule as webhook activation: only an explicitly non-renewing
  // subscription stays non-renewing; a trial that paid becomes active.
  const willRenew = subscription.status !== "non_renewing";
  const targetStatus: SubscriptionStatus = willRenew
    ? "active"
    : "non_renewing";
  const existingEndMs = subscription.currentPeriodEnd
    ? subscription.currentPeriodEnd.getTime()
    : 0;
  const nextEnd = new Date(
    Math.max(existingEndMs, payment.periodEnd.getTime()),
  );
  const same =
    subscription.status === targetStatus &&
    subscription.planId === payment.planId &&
    existingEndMs === nextEnd.getTime() &&
    (subscription.willRenew ?? true) === willRenew &&
    (willRenew ? !subscription.cancelledAt : true) &&
    subscription.lastPaymentReference === payment.reference;
  if (same) {
    return {
      success: true,
      changed: false,
      message: "Subscription already reflects its latest succeeded payment.",
    };
  }

  const $set: Record<string, unknown> = {
    status: targetStatus,
    willRenew,
    planId: payment.planId,
    currentPeriodEnd: nextEnd,
    lastPaymentReference: payment.reference,
  };
  const $unset: Record<string, 1> = {
    // Mirror webhook activation: a paid period ends any trial/dunning flow.
    trialWorkflowRunId: 1,
    dunningWorkflowRunId: 1,
    ...(willRenew && { cancelledAt: 1 }),
  };
  // Claim the full pre-state so concurrent repairs cannot both write audit
  // rows for the same transition (including status-preserving updates).
  const $and: Record<string, unknown>[] = [
    subscription.currentPeriodEnd
      ? { currentPeriodEnd: subscription.currentPeriodEnd }
      : {
          $or: [
            { currentPeriodEnd: { $exists: false } },
            { currentPeriodEnd: null },
          ],
        },
    subscription.cancelledAt
      ? { cancelledAt: subscription.cancelledAt }
      : { $or: [{ cancelledAt: { $exists: false } }, { cancelledAt: null }] },
  ];
  const claimed = await subscriptionModel.findOneAndUpdate(
    {
      _id: subscription._id,
      status: subscription.status,
      planId: subscription.planId,
      $and,
      $expr: {
        $and: [
          {
            $eq: [
              { $ifNull: ["$lastPaymentReference", null] },
              subscription.lastPaymentReference ?? null,
            ],
          },
          {
            $eq: [
              { $ifNull: ["$willRenew", true] },
              subscription.willRenew ?? true,
            ],
          },
        ],
      },
    },
    { $set, $unset },
    { returnDocument: "after" },
  );
  if (!claimed) {
    return {
      success: true,
      changed: false,
      message: "Subscription already reflects its latest succeeded payment.",
    };
  }

  await recordAudit({
    tenantId: subscription.tenant.toString(),
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "subscription_repaired",
    targetType: "tenant",
    targetId: tenantId,
    summary: `Re-applied succeeded payment to subscription for ${tenantName}`,
    metadata: {
      reason: trimmed,
      operation: "apply_payment",
      fromStatus: subscription.status,
      toStatus: targetStatus,
      paymentReference: payment.reference,
    },
    ...auditActorFields(actor),
  });

  return {
    success: true,
    changed: true,
    message: `Subscription updated to ${targetStatus} from its latest succeeded payment.`,
  };
};
