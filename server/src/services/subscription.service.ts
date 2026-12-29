import { randomUUID } from "node:crypto";
import { Types, type ClientSession } from "mongoose";
import logger from "../config/logger.js";
import { env } from "../config/keys.js";
import { getNextPeriodEnd } from "../libs/billing-period.js";
import { runInTransaction, txOptions } from "../libs/transaction.js";
import {
  isPaymentInitializationRetryReady,
  isPaymentVerificationRetryReady,
  PAYMENT_INITIALIZATION_RETRY_DELAY_MS,
  PAYMENT_VERIFICATION_RETRY_DELAY_MS,
} from "../libs/payment-initialization.js";
import { getTrialEndsAt } from "../libs/trial.js";
import { cancelWorkflow, triggerWorkflow } from "../workflows/client.js";
import { paystackProvider } from "./paystack.provider.js";
import { createNotification } from "./notification-feed.service.js";
import { captureServerEvent } from "../config/analytics.js";
import { formatNairaFromKobo } from "../libs/payment-metrics.js";
import subscriptionModel from "../models/subscription.model.js";
import subscriptionPaymentModel, {
  type ISubscriptionPayment,
} from "../models/subscription-payment.model.js";
import storeModel from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";
import memberModel from "../models/member.model.js";
import {
  BILLING_PLAN_IDS,
  BILLING_PLANS,
  type BillingPlanId,
  type ProviderPaymentEvent,
  type SubscriptionStatus,
} from "../types/subscription.js";
import {
  PaymentInitializationError,
  PaymentVerificationError,
  type PaymentProvider,
} from "./payment-provider.js";
import type { WebhookProcessorResult } from "../types/webhook.js";
import { normalizedEventName } from "../libs/webhook-outcome.js";

export class SubscriptionServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "SubscriptionServiceError";
  }
}

export type CheckoutStatusResult = {
  status: "pending" | "succeeded" | "failed";
  planId: BillingPlanId;
  subscriptionStatus?: SubscriptionStatus;
  currentPeriodEnd?: Date;
};

export type TenantSubscriptionResult = {
  status: SubscriptionStatus | "none";
  planId?: BillingPlanId;
  trialStartedAt?: Date;
  trialEndsAt?: Date;
  currentPeriodEnd?: Date;
  willRenew: boolean;
  cancelledAt?: Date;
  canUpdateCard: boolean;
};

export type StartTrialResult = {
  status: "trialing";
  planId: BillingPlanId;
  trialStartedAt: Date;
  trialEndsAt: Date;
};

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === 11000;

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getTenantOwner = async (
  tenantId: Types.ObjectId | string,
  session?: ClientSession | null,
) => {
  const tenant = await tenantModel
    .findById(tenantId)
    .select("owner")
    .session(session ?? null)
    .lean();
  if (!tenant?.owner) return null;

  const owner = await authUserModel
    .findById(tenant.owner)
    .select("email")
    .session(session ?? null)
    .lean();
  if (!owner) return null;

  return { _id: tenant.owner, email: owner.email };
};

export const getSubscriptionPlans = () =>
  BILLING_PLAN_IDS.map((id) => {
    const plan = BILLING_PLANS[id];
    return {
      id,
      name: plan.label,
      amount: plan.amount / 100,
      currency: plan.currency,
      billingPeriod: plan.billingPeriod,
      ...(plan.savingsLabel && { savings: plan.savingsLabel }),
    };
  });

/**
 * A failed checkout must not cancel a still-running free trial. Restore the
 * trial when it has time left; otherwise mark the subscription expired.
 */
const expireOrRestoreTrial = async (tenantId: Types.ObjectId) => {
  const subscription = await subscriptionModel
    .findOne({ tenant: tenantId })
    .select("status trialStartedAt trialEndsAt")
    .lean();
  if (!subscription || subscription.status !== "pending") return;

  const now = new Date();
  const trialIsRunning = Boolean(
    subscription.trialStartedAt &&
      subscription.trialEndsAt &&
      subscription.trialEndsAt > now,
  );
  await subscriptionModel.updateOne(
    { _id: subscription._id, status: "pending" },
    { $set: { status: trialIsRunning ? "trialing" : "expired" } },
  );
};

export const getTenantSubscription = async (
  tenantId: string,
): Promise<TenantSubscriptionResult> => {
  const subscription = await subscriptionModel
    .findOne({ tenant: new Types.ObjectId(tenantId) })
    .lean();

  if (!subscription) {
    return { status: "none", willRenew: false, canUpdateCard: false };
  }

  const now = new Date();
  const trialExpired =
    subscription.status === "trialing" &&
    Boolean(subscription.trialEndsAt && subscription.trialEndsAt <= now);
  const paidPeriodExpired =
    ["active", "past_due", "non_renewing"].includes(subscription.status) &&
    Boolean(
      subscription.currentPeriodEnd && subscription.currentPeriodEnd <= now,
    );

  let status = subscription.status;
  if (trialExpired || paidPeriodExpired) {
    await subscriptionModel.updateOne(
      { _id: subscription._id, status },
      { $set: { status: "expired" } },
    );
    status = "expired";
  }

  return {
    status,
    planId: subscription.planId,
    trialStartedAt: subscription.trialStartedAt,
    trialEndsAt: subscription.trialEndsAt,
    currentPeriodEnd: subscription.currentPeriodEnd,
    willRenew: subscription.willRenew,
    ...(subscription.cancelledAt && { cancelledAt: subscription.cancelledAt }),
    canUpdateCard:
      Boolean(subscription.providerSubscriptionCode) &&
      (status === "active" || status === "past_due"),
  };
};

/** Sweep stale trials and paid periods; called by the protected cron endpoint. */
export const expireStaleSubscriptions = async (now = new Date()) => {
  const result = await subscriptionModel.updateMany(
    {
      status: { $in: ["trialing", "active", "past_due", "non_renewing"] },
      $or: [
        { currentPeriodEnd: { $lte: now } },
        { status: "trialing", trialEndsAt: { $lte: now } },
      ],
    },
    { $set: { status: "expired" } },
  );
  return { expired: result.modifiedCount };
};

export const startTenantTrial = async (
  tenantId: string,
  userId: string,
  planId: BillingPlanId,
): Promise<StartTrialResult> => {
  if (!BILLING_PLAN_IDS.includes(planId)) {
    throw new SubscriptionServiceError("Choose a valid plan.", 400);
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const userObjectId = new Types.ObjectId(userId);
  const [user, store, existingSubscription] = await Promise.all([
    authUserModel
      // Membership is enforced by requireTenant; the user row no longer stores tenantId.
      .findById(userObjectId)
      .select("_id")
      .lean(),
    storeModel.exists({ tenantId: tenantObjectId }),
    subscriptionModel.findOne({ tenant: tenantObjectId }).lean(),
  ]);

  if (!user) {
    throw new SubscriptionServiceError("User account not found.", 404);
  }
  if (!store) {
    throw new SubscriptionServiceError(
      "Create your business profile before starting your trial.",
      409,
    );
  }

  const now = new Date();
  if (
    existingSubscription?.currentPeriodEnd &&
    existingSubscription.currentPeriodEnd > now &&
    ["active", "past_due", "non_renewing"].includes(
      existingSubscription.status,
    )
  ) {
    throw new SubscriptionServiceError(
      "Your business already has an active subscription.",
      409,
    );
  }

  if (existingSubscription?.trialStartedAt) {
    if (
      existingSubscription.status === "trialing" &&
      existingSubscription.trialEndsAt &&
      existingSubscription.trialEndsAt > now
    ) {
      throw new SubscriptionServiceError(
        "Your free trial is already running.",
        409,
      );
    }
    throw new SubscriptionServiceError(
      "This business has already used its free trial. Choose a plan to continue.",
      409,
    );
  }

  const trialStartedAt = now;
  const trialEndsAt = getTrialEndsAt(trialStartedAt);
  const values = {
    tenant: tenantObjectId,
    provider: "paystack",
    planId,
    status: "trialing" as const,
    trialStartedAt,
    trialEndsAt,
    willRenew: false,
  };
  const unset = {
    providerSubscriptionCode: 1,
    providerCustomerCode: 1,
    currentPeriodEnd: 1,
    lastPaymentReference: 1,
    cancelledAt: 1,
  };

  if (existingSubscription) {
    const claimed = await subscriptionModel.findOneAndUpdate(
      {
        _id: existingSubscription._id,
        trialStartedAt: { $exists: false },
      },
      { $set: values, $unset: unset },
      { returnDocument: "after" },
    );
    if (!claimed) {
      throw new SubscriptionServiceError(
        "This business has already used its free trial. Choose a plan to continue.",
        409,
      );
    }
  } else {
    try {
      await subscriptionModel.create(values);
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      throw new SubscriptionServiceError(
        "This business has already used its free trial. Choose a plan to continue.",
        409,
      );
    }
  }

  // A stale checkout must not activate later and overwrite the trial.
  await subscriptionPaymentModel.updateMany(
    { tenant: tenantObjectId, status: "pending" },
    { $set: { status: "failed" } },
  );
  await authUserModel.updateOne(
    { _id: userObjectId },
    { $set: { isOnboarded: true } },
  );

  logger.info(
    { tenantId, userId, planId, trialEndsAt },
    "Free trial started",
  );

  const trialRunId = await triggerWorkflow({
    workflowRunId: `trial-${tenantId}`,
    path: "trial-lifecycle",
    body: { tenantId, trialEndsAt: trialEndsAt.toISOString() },
  });
  if (trialRunId) {
    await subscriptionModel.updateOne(
      { tenant: tenantObjectId },
      { $set: { trialWorkflowRunId: trialRunId } },
    );
  }

  return { status: "trialing", planId, trialStartedAt, trialEndsAt };
};

export const initiateSubscriptionCheckout = async (
  tenantId: string,
  userId: string,
  planId: BillingPlanId,
  provider: PaymentProvider,
  returnTo?: string,
) => {
  if (!provider.isConfiguredForPlan(planId)) {
    throw new SubscriptionServiceError(
      "Subscription payments are not configured. Please contact support.",
      503,
    );
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const userObjectId = new Types.ObjectId(userId);
  const [user, store, existingSubscription] = await Promise.all([
    authUserModel
      // Membership is enforced by requireTenant; the user row no longer stores tenantId.
      .findById(userObjectId)
      .select("email")
      .lean(),
    storeModel.exists({ tenantId: tenantObjectId }),
    subscriptionModel.findOne({ tenant: tenantObjectId }).lean(),
  ]);

  if (!user) {
    throw new SubscriptionServiceError("User account not found.", 404);
  }
  if (!store) {
    throw new SubscriptionServiceError(
      "Create your business profile before choosing a subscription.",
      409,
    );
  }

  const now = new Date();
  if (
    existingSubscription?.currentPeriodEnd &&
    existingSubscription.currentPeriodEnd > now &&
    ["active", "past_due", "non_renewing"].includes(
      existingSubscription.status,
    )
  ) {
    throw new SubscriptionServiceError(
      "Your account already has an active subscription.",
      409,
    );
  }

  let payment = await subscriptionPaymentModel.findOne({
    tenant: tenantObjectId,
    status: "pending",
  });
  let isNewPayment = false;
  if (payment) {
    if (payment.planId !== planId) {
      throw new SubscriptionServiceError(
        "A subscription checkout is already in progress. Return to it before choosing another plan.",
        409,
      );
    }
    if (payment.authorizationUrl) {
      return {
        authorizationUrl: payment.authorizationUrl,
        reference: payment.reference,
        planId: payment.planId,
      };
    }

    const createdAt = payment.get("createdAt") as Date | undefined;
    if (
      !createdAt ||
      !isPaymentInitializationRetryReady(
        payment.initializationAttemptAt,
        createdAt,
      )
    ) {
      throw new SubscriptionServiceError(
        "Checkout is still being initialized. Please retry shortly.",
        409,
      );
    }

    const now = new Date();
    const retryCutoff = new Date(
      now.getTime() - PAYMENT_INITIALIZATION_RETRY_DELAY_MS,
    );
    const claimedPayment = await subscriptionPaymentModel.findOneAndUpdate(
      {
        _id: payment._id,
        status: "pending",
        authorizationUrl: { $exists: false },
        $or: [
          { initializationAttemptAt: { $lte: retryCutoff } },
          {
            initializationAttemptAt: { $exists: false },
            createdAt: { $lte: retryCutoff },
          },
        ],
      },
      { $set: { initializationAttemptAt: now } },
      { returnDocument: "after" },
    );
    if (!claimedPayment) {
      throw new SubscriptionServiceError(
        "Checkout is already being initialized. Please retry shortly.",
        409,
      );
    }
    payment = claimedPayment;
    let verified: Awaited<
      ReturnType<PaymentProvider["verifyTransaction"]>
    > | undefined;
    try {
      verified = await provider.verifyTransaction(payment.reference);
    } catch (error) {
      if (
        !(error instanceof PaymentVerificationError) ||
        error.outcome !== "not_found"
      ) {
        logger.warn(
          {
            reference: payment.reference,
            message:
              error instanceof Error
                ? error.message
                : "Unknown transaction verification error.",
          },
          "Could not reconcile the pending checkout before retrying",
        );
        throw new SubscriptionServiceError(
          "We could not confirm the existing checkout. Retry shortly; no new payment attempt was created.",
          503,
        );
      }

      logger.warn(
        { reference: payment.reference },
        "Paystack has no transaction for the pending reference; retrying the same reference",
      );
    }

    if (verified) {
      if (
        verified.reference !== payment.reference ||
        verified.amount !== payment.amount ||
        verified.currency !== payment.currency
      ) {
        logger.error(
          { reference: payment.reference },
          "Paystack verification did not match the pending checkout retry",
        );
        throw new SubscriptionServiceError(
          "We could not confirm the existing checkout. Please contact support before trying another plan.",
          409,
        );
      }

      if (verified.status === "success") {
        await processProviderPaymentEvent(
          { ...verified, type: "payment.succeeded" },
          provider,
        );
        throw new SubscriptionServiceError(
          "This payment has already been confirmed. Refresh your account to continue.",
          409,
        );
      }

      if (["failed", "abandoned"].includes(verified.status)) {
        await subscriptionPaymentModel.updateOne(
          { _id: payment._id, status: "pending" },
          { $set: { status: "failed" } },
        );
        await expireOrRestoreTrial(tenantObjectId);
        payment = null;
      } else if (verified.authorizationUrl) {
        payment.authorizationUrl = verified.authorizationUrl;
        await payment.save();
        return {
          authorizationUrl: verified.authorizationUrl,
          reference: payment.reference,
          planId: payment.planId,
        };
      } else {
        throw new SubscriptionServiceError(
          "The existing checkout is still being processed. No new payment attempt was created; please retry shortly.",
          409,
        );
      }
    }
  }

  if (!payment) {
    const plan = BILLING_PLANS[planId];
    const reference = randomUUID();
    try {
      payment = await subscriptionPaymentModel.create({
        tenant: tenantObjectId,
        user: userObjectId,
        planId,
        provider: provider.name,
        reference,
        amount: plan.amount,
        currency: plan.currency,
        status: "pending",
        initializationAttemptAt: new Date(),
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      throw new SubscriptionServiceError(
        "A subscription checkout is already in progress. Return to it before choosing another plan.",
        409,
      );
    }
    isNewPayment = true;
  }

  if (isNewPayment) {
    // Upgrading during a trial must not cancel the trial if the Paystack
    // checkout is abandoned before a payment is confirmed.
    const trialStillRunning = Boolean(
      existingSubscription?.status === "trialing" &&
        existingSubscription.trialEndsAt &&
        existingSubscription.trialEndsAt > now,
    );
    try {
      await subscriptionModel.findOneAndUpdate(
        { tenant: tenantObjectId },
        {
          $set: {
            tenant: tenantObjectId,
            provider: provider.name,
            planId,
            status: trialStillRunning ? "trialing" : "pending",
            willRenew: !trialStillRunning,
          },
          $unset: {
            providerSubscriptionCode: 1,
            providerCustomerCode: 1,
            currentPeriodEnd: 1,
            lastPaymentReference: 1,
          },
        },
        { upsert: true, returnDocument: "after", runValidators: true },
      );
    } catch (error) {
      await subscriptionPaymentModel.updateOne(
        { _id: payment._id, status: "pending" },
        { $set: { status: "failed" } },
      );
      throw error;
    }
  }

  const plan = BILLING_PLANS[planId];
  // Paystack sends the customer back here; the reference lets the page follow
  // the checkout. returnTo is validated as a relative path by the schema.
  const callbackUrl = new URL(
    returnTo ?? "/onboarding?step=4",
    env.CLIENT_URL,
  );
  callbackUrl.searchParams.set("reference", payment.reference);
  let checkout: Awaited<ReturnType<PaymentProvider["initializeSubscription"]>>;
  try {
    checkout = await provider.initializeSubscription({
      email: user.email,
      planId,
      reference: payment.reference,
      callbackUrl: callbackUrl.toString(),
      paymentId: payment._id.toString(),
    });
  } catch (error) {
    const outcome =
      error instanceof PaymentInitializationError
        ? error.outcome
        : "uncertain";
    if (outcome === "rejected") {
      await subscriptionPaymentModel.updateOne(
        { _id: payment._id, status: "pending" },
        { $set: { status: "failed" } },
      );
      await expireOrRestoreTrial(tenantObjectId);
    }
    logger.warn(
      {
        reference: payment.reference,
        outcome,
        message:
          error instanceof Error
            ? error.message
            : "Unknown Paystack initialization error.",
      },
      outcome === "uncertain"
        ? "Paystack checkout initialization outcome is uncertain; retaining its reference"
        : "Paystack rejected the subscription checkout request",
    );
    throw new SubscriptionServiceError(
      outcome === "uncertain"
        ? "Checkout could not be confirmed. Retry this plan shortly; the same payment attempt will be reused."
        : "Paystack rejected this checkout request. Please check the plan configuration or try again.",
      outcome === "uncertain" ? 503 : 502,
    );
  }

  if (checkout.reference !== payment.reference) {
    logger.error(
      {
        expectedReference: payment.reference,
        returnedReference: checkout.reference,
      },
      "Paystack returned a different checkout reference",
    );
    throw new SubscriptionServiceError(
      "Checkout could not be confirmed. Retry this plan shortly; the same payment attempt will be reused.",
      503,
    );
  }

  payment.authorizationUrl = checkout.authorizationUrl;
  await payment.save();
  return {
    authorizationUrl: checkout.authorizationUrl,
    reference: checkout.reference,
    planId,
  };
};

type ActivationOutcome =
  | { kind: "noop" }
  | { kind: "renewal_mismatch"; planId: BillingPlanId }
  | { kind: "mismatch"; planId: BillingPlanId }
  | { kind: "customer_mismatch"; tenantId: string }
  | {
      kind: "activated";
      payment: ISubscriptionPayment;
      wasAlreadySucceeded: boolean;
      notifyPayment: boolean;
      workflowsToCancel: string[];
    };

type PaymentProcessingOptions = {
  /**
   * When true, commits the local state change but skips the post-commit
   * side effects (workflow cancellation, analytics, notification). Used only
   * by admin local-record replays, which must never call providers or notify
   * customers.
   */
  localOnly?: boolean;
};

const activateFromSuccessfulPayment = async (
  event: Extract<ProviderPaymentEvent, { type: "payment.succeeded" }>,
  provider: PaymentProvider,
  options: PaymentProcessingOptions = {},
): Promise<WebhookProcessorResult> => {
  // Payment, subscription and onboarding flag commit together so a crash can
  // never record a payment without activating the plan (or the reverse). The
  // work can be retried on write conflicts or duplicate keys, so every read
  // uses the session and all side effects run after the commit.
  const work = async (
    session: ClientSession | null,
  ): Promise<ActivationOutcome> => {
    let payment = await subscriptionPaymentModel
      .findOne({ reference: event.reference })
      .session(session ?? null);

    // A renewal arrives without a local checkout row, so this event creates
    // the payment already `succeeded`. It still needs the payment notification
    // exactly once, unlike a replay that finds the row already succeeded.
    let createdRenewalPayment = false;
    if (!payment) {
      // A renewal charge.success carries the plan and customer but no
      // subscription code; invoice.update carries the code. Either can arrive
      // before subscription.create has stored the code, so fall back to the
      // customer code saved at checkout.
      let subscription = event.subscriptionCode
        ? await subscriptionModel
            .findOne({
              provider: provider.name,
              providerSubscriptionCode: event.subscriptionCode,
            })
            .session(session ?? null)
        : null;
      if (
        !subscription &&
        event.customerCode &&
        (event.subscriptionCode || event.planId)
      ) {
        const filter: Record<string, unknown> = {
          provider: provider.name,
          providerCustomerCode: event.customerCode,
          ...(event.planId && { planId: event.planId }),
        };
        if (event.subscriptionCode) {
          filter.$or = [
            { providerSubscriptionCode: { $exists: false } },
            { providerSubscriptionCode: null },
            { providerSubscriptionCode: event.subscriptionCode },
          ];
        }
        subscription = await subscriptionModel
          .findOne(filter)
          .session(session ?? null);
      }
      if (!subscription) {
        if (event.subscriptionCode || event.planId) {
          logger.warn(
            {
              reference: event.reference,
              subscriptionCode: event.subscriptionCode,
              planId: event.planId,
            },
            "Subscription payment could not be matched to a business",
          );
        }
        return { kind: "noop" };
      }

      const owner = await getTenantOwner(subscription.tenant, session);
      const renewalPlan = BILLING_PLANS[subscription.planId];
      if (
        event.amount !== renewalPlan.amount ||
        event.currency !== renewalPlan.currency
      ) {
        return { kind: "renewal_mismatch", planId: subscription.planId };
      }

      const periodEnd = getNextPeriodEnd(
        event.paidAt,
        event.nextPaymentAt,
        subscription.currentPeriodEnd,
        renewalPlan.months,
      );
      [payment] = await subscriptionPaymentModel.create(
        [
          {
            tenant: subscription.tenant,
            ...(owner && { user: owner._id }),
            planId: subscription.planId,
            provider: provider.name,
            reference: event.reference,
            amount: event.amount,
            currency: renewalPlan.currency,
            status: "succeeded",
            paidAt: event.paidAt,
            periodEnd,
          },
        ],
        txOptions(session),
      );
      createdRenewalPayment = true;
    }

    if (!payment) return { kind: "noop" };

    const plan = BILLING_PLANS[payment.planId];
    if (event.amount !== payment.amount || event.currency !== payment.currency) {
      if (payment.status === "pending") {
        await subscriptionPaymentModel.updateOne(
          { _id: payment._id, status: "pending" },
          { $set: { status: "failed" } },
          txOptions(session),
        );
      }
      return { kind: "mismatch", planId: payment.planId };
    }

    const owner = await getTenantOwner(payment.tenant, session);
    const payer = payment.user
      ? await authUserModel
          .findById(payment.user)
          .select("email")
          .session(session ?? null)
          .lean()
      : owner;
    if (
      event.customerEmail &&
      payer?.email.toLowerCase() !== event.customerEmail.toLowerCase()
    ) {
      if (payment.status === "pending") {
        await subscriptionPaymentModel.updateOne(
          { _id: payment._id, status: "pending" },
          { $set: { status: "failed" } },
          txOptions(session),
        );
      }
      return { kind: "customer_mismatch", tenantId: payment.tenant.toString() };
    }

    const periodEnd =
      payment.periodEnd ??
      getNextPeriodEnd(event.paidAt, event.nextPaymentAt, undefined, plan.months);

    const paymentWasAlreadySucceeded = payment.status === "succeeded";
    if (!paymentWasAlreadySucceeded) {
      payment.status = "succeeded";
      payment.paidAt = event.paidAt;
      payment.periodEnd = periodEnd;
    }

    const existingSubscription = await subscriptionModel
      .findOne({ tenant: payment.tenant })
      .session(session ?? null);
    // A paid plan ends any trial or dunning sequence still running. The
    // cancellation is a QStash call, so it happens after the commit.
    const workflowsToCancel = [
      existingSubscription?.trialWorkflowRunId,
      existingSubscription?.dunningWorkflowRunId,
    ].filter((runId): runId is string => Boolean(runId));
    const willRenew = existingSubscription?.status !== "non_renewing";
    await subscriptionModel.findOneAndUpdate(
      { tenant: payment.tenant },
      {
        $set: {
          tenant: payment.tenant,
          provider: provider.name,
          planId: payment.planId,
          status: willRenew ? "active" : "non_renewing",
          willRenew,
          lastPaymentReference: payment.reference,
          ...(event.subscriptionCode && {
            providerSubscriptionCode: event.subscriptionCode,
          }),
          ...(event.customerCode && {
            providerCustomerCode: event.customerCode,
          }),
        },
        $unset: {
          trialWorkflowRunId: 1,
          dunningWorkflowRunId: 1,
          cancelledAt: 1,
        },
        $max: { currentPeriodEnd: periodEnd },
      },
      {
        ...txOptions(session),
        upsert: true,
        returnDocument: "after",
        runValidators: true,
      },
    );

    const onboardingUserId = payment.user ?? owner?._id;
    if (onboardingUserId) {
      await authUserModel.updateOne(
        { _id: onboardingUserId },
        { $set: { isOnboarded: true } },
        txOptions(session),
      );
    }
    if (!paymentWasAlreadySucceeded) {
      await payment.save(txOptions(session));
    }

    return {
      kind: "activated",
      payment,
      wasAlreadySucceeded: paymentWasAlreadySucceeded,
      notifyPayment: createdRenewalPayment || !paymentWasAlreadySucceeded,
      workflowsToCancel,
    };
  };

  let outcome: ActivationOutcome | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      outcome = await runInTransaction(work);
      break;
    } catch (error) {
      // Two webhook deliveries can race to create the renewal payment or the
      // subscription row. The duplicate-key error aborts the transaction, so
      // run it again: the next attempt reads the committed row and no-ops the
      // insert instead of restoring the payment with a second transaction.
      if (!isDuplicateKeyError(error) || attempt === 2) throw error;
    }
  }
  const base = {
    processor: "subscription" as const,
    eventType: "charge.success",
    reference: event.reference,
  };
  if (!outcome) {
    return { ...base, outcome: "ignored" };
  }

  if (outcome.kind === "renewal_mismatch") {
    logger.error(
      { reference: event.reference, planId: outcome.planId },
      "Paystack renewal did not match the configured subscription plan",
    );
    return { ...base, outcome: "mismatch" };
  }
  if (outcome.kind === "mismatch") {
    logger.error(
      { reference: event.reference, planId: outcome.planId },
      "Paystack payment did not match the expected checkout amount",
    );
    return { ...base, outcome: "mismatch" };
  }
  if (outcome.kind === "customer_mismatch") {
    logger.error(
      { reference: event.reference, tenantId: outcome.tenantId },
      "Paystack payment customer did not match the checkout account",
    );
    return { ...base, outcome: "mismatch", tenantId: outcome.tenantId };
  }
  if (outcome.kind !== "activated") {
    return { ...base, outcome: "ignored" };
  }

  const { payment, wasAlreadySucceeded, notifyPayment, workflowsToCancel } =
    outcome;
  if (!options.localOnly) {
    for (const runId of workflowsToCancel) {
      await cancelWorkflow(runId);
    }
    if (!wasAlreadySucceeded) {
      captureServerEvent(
        payment.user?.toString() ?? `tenant:${payment.tenant.toString()}`,
        "subscription_started",
        {
          tenantId: payment.tenant.toString(),
          planId: payment.planId,
          amount: payment.amount,
        },
      );
    }
    if (notifyPayment) {
      await createNotification({
        tenantId: payment.tenant,
        type: "subscription_payment",
        title: "Subscription payment received",
        message: `${formatNairaFromKobo(event.amount)} · ${BILLING_PLANS[payment.planId]?.label ?? payment.planId}`,
        href: "/dashboard/settings/billing",
        audience: "owner",
        dedupeKey: `subscription_payment:${payment.reference}`,
      });
    }
  }
  return {
    processor: "subscription",
    outcome: wasAlreadySucceeded ? "duplicate" : "applied",
    eventType: "charge.success",
    reference: event.reference,
    tenantId: payment.tenant.toString(),
  };
};

export const processProviderPaymentEvent = async (
  event: ProviderPaymentEvent,
  provider: PaymentProvider,
  options: PaymentProcessingOptions = {},
): Promise<WebhookProcessorResult> => {
  const base = {
    processor: "subscription" as const,
    eventType: normalizedEventName(event.type),
    ...("reference" in event && event.reference
      ? { reference: event.reference }
      : {}),
  };

  switch (event.type) {
    case "payment.succeeded":
      return await activateFromSuccessfulPayment(event, provider, options);
    case "subscription.created": {
      if (!event.customerEmail) {
        return { ...base, outcome: "ignored" };
      }
      const customer = await authUserModel
        .findOne({
          email: new RegExp(`^${escapeRegex(event.customerEmail)}$`, "i"),
        })
        .select("_id")
        .lean();
      if (!customer) return { ...base, outcome: "ignored" };
      const member = await memberModel
        .findOne({ userId: customer._id.toString() })
        .select("organizationId")
        .lean();
      if (!member) return { ...base, outcome: "ignored" };
      // subscription.create is sent around the first payment, while the local
      // row can still be trialing, expired or active; record the code on
      // whichever row the business has.
      const subscription = await subscriptionModel.findOne({
        tenant: new Types.ObjectId(member.organizationId),
        provider: provider.name,
      });
      if (!subscription) return { ...base, outcome: "ignored" };

      subscription.providerSubscriptionCode = event.subscriptionCode;
      if (event.customerCode) {
        subscription.providerCustomerCode = event.customerCode;
      }
      if (
        event.nextPaymentAt &&
        event.nextPaymentAt > new Date() &&
        ["active", "past_due", "non_renewing"].includes(subscription.status) &&
        (!subscription.currentPeriodEnd ||
          event.nextPaymentAt > subscription.currentPeriodEnd)
      ) {
        subscription.currentPeriodEnd = event.nextPaymentAt;
      }
      await subscription.save();
      return {
        ...base,
        outcome: "applied",
        tenantId: subscription.tenant.toString(),
      };
    }
    case "subscription.payment_failed": {
      const subscription = await subscriptionModel.findOneAndUpdate(
        {
          provider: provider.name,
          providerSubscriptionCode: event.subscriptionCode,
          status: { $in: ["active", "past_due"] },
        },
        { $set: { status: "past_due" } },
        { returnDocument: "after" },
      );
      if (!subscription) return { ...base, outcome: "ignored" };
      await createNotification({
        tenantId: subscription.tenant,
        type: "subscription_payment_failed",
        title: "Subscription payment failed",
        message:
          "Update your payment details to avoid losing access at the end of the period.",
        href: "/dashboard/settings/billing",
        audience: "owner",
        dedupeKey: `subscription_payment_failed:${event.subscriptionCode}:${new Date().toISOString().slice(0, 10)}`,
      });
      const dunningRunId = await triggerWorkflow({
        workflowRunId: `dunning-${subscription._id.toString()}`,
        path: "payment-dunning",
        body: { tenantId: subscription.tenant.toString() },
      });
      if (dunningRunId) {
        await subscriptionModel.updateOne(
          { _id: subscription._id },
          { $set: { dunningWorkflowRunId: dunningRunId } },
        );
      }
      return {
        ...base,
        outcome: "applied",
        tenantId: subscription.tenant.toString(),
      };
    }
    case "subscription.non_renewing":
    case "subscription.disabled": {
      const subscription = await subscriptionModel.findOne({
        provider: provider.name,
        providerSubscriptionCode: event.subscriptionCode,
      });
      if (!subscription) return { ...base, outcome: "ignored" };

      const remainsPaid =
        subscription.currentPeriodEnd !== undefined &&
        subscription.currentPeriodEnd > new Date();
      subscription.willRenew = false;
      subscription.status = remainsPaid ? "non_renewing" : "expired";
      subscription.cancelledAt = subscription.cancelledAt ?? new Date();
      await subscription.save();
      return {
        ...base,
        outcome: "applied",
        tenantId: subscription.tenant.toString(),
      };
    }
    case "dispute.updated":
      return { ...base, outcome: "ignored" };
  }
};

export const getSubscriptionCheckoutStatus = async (
  tenantId: string,
  reference: string,
  provider: PaymentProvider,
): Promise<CheckoutStatusResult> => {
  let payment = await subscriptionPaymentModel.findOne({
    tenant: new Types.ObjectId(tenantId),
    reference,
  });
  if (!payment) {
    throw new SubscriptionServiceError("Subscription checkout not found.", 404);
  }
  if (!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(reference)) {
    throw new SubscriptionServiceError("Invalid checkout reference.", 400);
  }

  if (
    payment.status === "pending" &&
    !provider.isConfiguredForPlan(payment.planId)
  ) {
    throw new SubscriptionServiceError(
      "Paystack is not configured to verify this payment.",
      503,
    );
  }

  if (payment.status === "pending") {
    const now = Date.now();
    if (isPaymentVerificationRetryReady(payment.verificationAttemptAt, now)) {
      const retryCutoff = new Date(now - PAYMENT_VERIFICATION_RETRY_DELAY_MS);
      const claimed = await subscriptionPaymentModel.findOneAndUpdate(
        {
          _id: payment._id,
          status: "pending",
          $or: [
            { verificationAttemptAt: { $exists: false } },
            { verificationAttemptAt: { $lte: retryCutoff } },
          ],
        },
        { $set: { verificationAttemptAt: new Date(now) } },
        { returnDocument: "after" },
      );

      if (claimed) {
        try {
          const verified = await provider.verifyTransaction(payment.reference);
          if (
            verified.reference !== payment.reference ||
            verified.amount !== payment.amount ||
            verified.currency !== payment.currency
          ) {
            await subscriptionPaymentModel.updateOne(
              { _id: payment._id, status: "pending" },
              { $set: { status: "failed" } },
            );
            logger.error(
              { reference: payment.reference, planId: payment.planId },
              "Paystack verification did not match the pending checkout",
            );
            throw new SubscriptionServiceError(
              "We could not confirm this payment. Please contact support before trying again.",
              409,
            );
          }

          if (verified.status === "success") {
            await processProviderPaymentEvent(
              { ...verified, type: "payment.succeeded" },
              provider,
            );
          } else if (["failed", "abandoned"].includes(verified.status)) {
            await subscriptionPaymentModel.updateOne(
              { _id: payment._id, status: "pending" },
              { $set: { status: "failed" } },
            );
            await expireOrRestoreTrial(payment.tenant);
          } else {
            logger.info(
              { reference: payment.reference },
              "Paystack has not confirmed the transaction yet; it will be checked again",
            );
          }
        } catch (error) {
          if (
            error instanceof PaymentVerificationError &&
            error.outcome === "not_found"
          ) {
            logger.info(
              { reference: payment.reference },
              "Paystack has no transaction for this reference yet; keeping the checkout pending",
            );
          } else if (error instanceof PaymentVerificationError) {
            throw new SubscriptionServiceError(
              "We could not confirm this payment with Paystack right now. Please retry shortly.",
              503,
            );
          } else {
            throw error;
          }
        }
      }
    }
  }

  // The webhook may have confirmed the payment while we were verifying (or
  // while a verification was already claimed), so always return fresh state.
  const latestPayment = await subscriptionPaymentModel.findById(payment._id);
  if (!latestPayment) {
    throw new Error("Subscription checkout record could not be reloaded.");
  }
  payment = latestPayment;

  const subscription = await subscriptionModel.findOne({
    tenant: payment.tenant,
  });
  return {
    status: payment.status,
    planId: payment.planId,
    subscriptionStatus: subscription?.status,
    currentPeriodEnd: subscription?.currentPeriodEnd,
  };
};

export const listSubscriptionPaymentsService = async (tenantId: string) => {
  const payments = await subscriptionPaymentModel
    .find({ tenant: new Types.ObjectId(tenantId) })
    .sort({ paidAt: -1, _id: -1 })
    .limit(50)
    .select("planId reference amount currency status paidAt periodEnd")
    .lean();

  return payments.map((payment) => ({
    _id: payment._id.toString(),
    planId: payment.planId,
    reference: payment.reference,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    paidAt: payment.paidAt ?? null,
    periodEnd: payment.periodEnd ?? null,
  }));
};

/**
 * Stops the renewal. Access stays until the end of the paid period (or the
 * trial end). For paid Paystack subscriptions the provider is disabled first;
 * if that fails nothing local changes, so we never promise a cancel the
 * provider would still charge for.
 */
export const cancelTenantSubscriptionService = async (
  tenantId: string,
): Promise<
  | { success: true; message: string; accessUntil: Date | null }
  | { success: false; status: number; message: string }
> => {
  const subscription = await subscriptionModel.findOne({
    tenant: new Types.ObjectId(tenantId),
  });
  if (!subscription) {
    return { success: false, status: 404, message: "No subscription found." };
  }
  if (["expired", "none", "pending"].includes(subscription.status)) {
    return {
      success: false,
      status: 400,
      message: "There is no active subscription to cancel.",
    };
  }

  if (subscription.status === "trialing") {
    if (subscription.cancelledAt) {
      return {
        success: true,
        message: "Trial reminders are already stopped.",
        accessUntil: subscription.trialEndsAt ?? null,
      };
    }
    await cancelWorkflow(subscription.trialWorkflowRunId);
    subscription.willRenew = false;
    subscription.cancelledAt = new Date();
    await subscription.save();
    return {
      success: true,
      message:
        "Trial reminders stopped. Your trial still runs until it ends and no plan will be charged.",
      accessUntil: subscription.trialEndsAt ?? null,
    };
  }

  if (!subscription.willRenew && subscription.status === "non_renewing") {
    return {
      success: true,
      message: "Renewal is already stopped.",
      accessUntil: subscription.currentPeriodEnd ?? null,
    };
  }

  if (subscription.providerSubscriptionCode) {
    try {
      await paystackProvider.disableSubscription(
        subscription.providerSubscriptionCode,
      );
    } catch (error) {
      logger.error(
        { err: error, tenantId },
        "Paystack subscription could not be disabled",
      );
      return {
        success: false,
        status: 502,
        message:
          "The payment provider could not stop the renewal. Please try again or contact support.",
      };
    }
  }

  await cancelWorkflow(subscription.dunningWorkflowRunId);
  await cancelWorkflow(subscription.trialWorkflowRunId);

  subscription.willRenew = false;
  subscription.status =
    subscription.currentPeriodEnd &&
    subscription.currentPeriodEnd > new Date()
      ? "non_renewing"
      : "expired";
  subscription.cancelledAt = subscription.cancelledAt ?? new Date();
  await subscription.save();

  logger.info({ tenantId }, "Subscription renewal cancelled");
  return {
    success: true,
    message:
      "Renewal stopped. You keep access until the end of the paid period.",
    accessUntil: subscription.currentPeriodEnd ?? null,
  };
};

/**
 * Undoes a paid cancellation while the current period is still running.
 * Paystack is re-enabled first; if that fails nothing local changes, so we
 * never show a renewed plan while the provider would not charge it.
 */
export const resumeTenantSubscriptionService = async (
  tenantId: string,
): Promise<
  | { success: true; message: string; accessUntil: Date | null }
  | { success: false; status: number; message: string }
> => {
  const subscription = await subscriptionModel.findOne({
    tenant: new Types.ObjectId(tenantId),
  });
  if (!subscription) {
    return { success: false, status: 404, message: "No subscription found." };
  }
  if (subscription.status === "trialing") {
    return {
      success: false,
      status: 400,
      message:
        "Free trials do not renew automatically. Choose a plan to continue after your trial ends.",
    };
  }
  if (subscription.status !== "non_renewing") {
    return {
      success: false,
      status: 400,
      message:
        subscription.status === "expired"
          ? "Your paid period has ended. Choose a plan to continue."
          : "Your renewal is already active.",
    };
  }
  if (
    !subscription.currentPeriodEnd ||
    subscription.currentPeriodEnd <= new Date()
  ) {
    subscription.status = "expired";
    subscription.willRenew = false;
    await subscription.save();
    return {
      success: false,
      status: 400,
      message: "Your paid period has ended. Choose a plan to continue.",
    };
  }

  if (subscription.providerSubscriptionCode) {
    try {
      await paystackProvider.enableSubscription(
        subscription.providerSubscriptionCode,
      );
    } catch (error) {
      logger.error(
        { err: error, tenantId },
        "Paystack subscription could not be re-enabled",
      );
      return {
        success: false,
        status: 502,
        message:
          "The payment provider could not resume the renewal. Please try again or contact support.",
      };
    }
  }

  subscription.willRenew = true;
  subscription.status = "active";
  subscription.cancelledAt = undefined;
  await subscription.save();

  logger.info({ tenantId }, "Subscription renewal resumed");
  return {
    success: true,
    message:
      "Renewal resumed. Your plan will continue to renew at the end of the period.",
    accessUntil: subscription.currentPeriodEnd ?? null,
  };
};

/**
 * Returns Paystack's hosted subscription management link so the owner can
 * update the card on a running or past-due plan. The link is generated on
 * demand because it carries a short-lived token.
 */
export const createSubscriptionCardLinkService = async (
  tenantId: string,
): Promise<
  | { success: true; url: string }
  | { success: false; status: number; message: string }
> => {
  const subscription = await subscriptionModel.findOne({
    tenant: new Types.ObjectId(tenantId),
  });
  if (!subscription) {
    return { success: false, status: 404, message: "No subscription found." };
  }
  if (
    subscription.currentPeriodEnd &&
    subscription.currentPeriodEnd <= new Date() &&
    ["active", "past_due", "non_renewing"].includes(subscription.status)
  ) {
    subscription.status = "expired";
    subscription.willRenew = false;
    await subscription.save();
    return {
      success: false,
      status: 400,
      message: "Your paid period has ended. Choose a plan to continue.",
    };
  }
  if (!subscription.providerSubscriptionCode) {
    return {
      success: false,
      status: 400,
      message: "There is no saved card to update for this plan.",
    };
  }
  if (
    subscription.status !== "active" &&
    subscription.status !== "past_due"
  ) {
    return {
      success: false,
      status: 400,
      message:
        subscription.status === "non_renewing"
          ? "Your renewal is stopped. Resume renewal before updating your card."
          : "Your plan is not active. Choose a plan to continue.",
    };
  }

  try {
    const url = await paystackProvider.getSubscriptionManageLink(
      subscription.providerSubscriptionCode,
    );
    return { success: true, url };
  } catch (error) {
    logger.error(
      { err: error, tenantId },
      "Paystack card update link could not be created",
    );
    return {
      success: false,
      status: 502,
      message:
        "The payment provider could not open the card update page. Please try again or contact support.",
    };
  }
};
