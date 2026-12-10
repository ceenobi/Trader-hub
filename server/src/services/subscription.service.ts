import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import logger from "../config/logger.js";
import { env } from "../config/keys.js";
import { getNextPeriodEnd } from "../libs/billing-period.js";
import {
  isPaymentInitializationRetryReady,
  isPaymentVerificationRetryReady,
  PAYMENT_INITIALIZATION_RETRY_DELAY_MS,
  PAYMENT_VERIFICATION_RETRY_DELAY_MS,
} from "../libs/payment-initialization.js";
import { getTrialEndsAt } from "../libs/trial.js";
import subscriptionModel from "../models/subscription.model.js";
import subscriptionPaymentModel from "../models/subscription-payment.model.js";
import storeModel from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import userModel from "../models/user.model.js";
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

const getTenantOwner = async (tenantId: Types.ObjectId | string) => {
  const tenant = await tenantModel
    .findById(tenantId)
    .select("owner")
    .lean();
  if (!tenant?.owner) return null;

  const owner = await userModel
    .findById(tenant.owner)
    .select("email")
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
    return { status: "none", willRenew: false };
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
    userModel
      .findOne({ _id: userObjectId, tenantId: tenantObjectId })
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
  await userModel.updateOne(
    { _id: userObjectId },
    { $set: { isOnboarded: true } },
  );

  logger.info(
    { tenantId, userId, planId, trialEndsAt },
    "Free trial started",
  );

  return { status: "trialing", planId, trialStartedAt, trialEndsAt };
};

export const initiateSubscriptionCheckout = async (
  tenantId: string,
  userId: string,
  planId: BillingPlanId,
  provider: PaymentProvider,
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
    userModel
      .findOne({ _id: userObjectId, tenantId: tenantObjectId })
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
  let checkout: Awaited<ReturnType<PaymentProvider["initializeSubscription"]>>;
  try {
    checkout = await provider.initializeSubscription({
      email: user.email,
      planId,
      reference: payment.reference,
      callbackUrl: new URL("/onboarding?step=4", env.CLIENT_URL).toString(),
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

const activateFromSuccessfulPayment = async (
  event: Extract<ProviderPaymentEvent, { type: "payment.succeeded" }>,
  provider: PaymentProvider,
) => {
  let payment = await subscriptionPaymentModel.findOne({
    reference: event.reference,
  });

  if (!payment && event.subscriptionCode) {
    const subscription = await subscriptionModel.findOne({
      provider: provider.name,
      providerSubscriptionCode: event.subscriptionCode,
    });
    if (!subscription) return;

    const owner = await getTenantOwner(subscription.tenant);
    const plan = BILLING_PLANS[subscription.planId];
    if (event.amount !== plan.amount || event.currency !== plan.currency) {
      logger.error(
        { reference: event.reference, planId: subscription.planId },
        "Paystack renewal did not match the configured subscription plan",
      );
      return;
    }

    const periodEnd = getNextPeriodEnd(
      event.paidAt,
      event.nextPaymentAt,
      subscription.currentPeriodEnd,
      plan.months,
    );
    try {
      payment = await subscriptionPaymentModel.create({
        tenant: subscription.tenant,
        ...(owner && { user: owner._id }),
        planId: subscription.planId,
        provider: provider.name,
        reference: event.reference,
        amount: event.amount,
        currency: plan.currency,
        status: "succeeded",
        paidAt: event.paidAt,
        periodEnd,
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      payment = await subscriptionPaymentModel.findOne({
        reference: event.reference,
      });
    }
  }

  if (!payment) return;

  const plan = BILLING_PLANS[payment.planId];
  if (event.amount !== payment.amount || event.currency !== payment.currency) {
    if (payment.status === "pending") {
      await subscriptionPaymentModel.updateOne(
        { _id: payment._id, status: "pending" },
        { $set: { status: "failed" } },
      );
    }
    logger.error(
      { reference: event.reference, planId: payment.planId },
      "Paystack payment did not match the expected checkout amount",
    );
    return;
  }

  const owner = await getTenantOwner(payment.tenant);
  const payer = payment.user
    ? await userModel.findById(payment.user).select("email").lean()
    : owner;
  if (
    event.customerEmail &&
    payer?.email.toLowerCase() !== event.customerEmail.toLowerCase()
  ) {
    if (payment.status === "pending") {
      await subscriptionPaymentModel.updateOne(
        { _id: payment._id, status: "pending" },
        { $set: { status: "failed" } },
      );
    }
    logger.error(
      {
        reference: event.reference,
        tenantId: payment.tenant.toString(),
      },
      "Paystack payment customer did not match the checkout account",
    );
    return;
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

  const existingSubscription = await subscriptionModel.findOne({
    tenant: payment.tenant,
  });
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
      $max: { currentPeriodEnd: periodEnd },
    },
    { upsert: true, returnDocument: "after", runValidators: true },
  );

  const onboardingUserId = payment.user ?? owner?._id;
  if (onboardingUserId) {
    await userModel.updateOne(
      { _id: onboardingUserId },
      { $set: { isOnboarded: true } },
    );
  }
  if (!paymentWasAlreadySucceeded) {
    await payment.save();
  }
};

export const processProviderPaymentEvent = async (
  event: ProviderPaymentEvent,
  provider: PaymentProvider,
): Promise<void> => {
  switch (event.type) {
    case "payment.succeeded":
      await activateFromSuccessfulPayment(event, provider);
      return;
    case "subscription.created": {
      if (!event.customerEmail) return;
      const customer = await userModel
        .findOne({
          email: new RegExp(`^${escapeRegex(event.customerEmail)}$`, "i"),
        })
        .select("_id tenantId")
        .lean();
      if (!customer?.tenantId) return;
      const subscription = await subscriptionModel.findOne({
        tenant: customer.tenantId,
        provider: provider.name,
        status: { $in: ["pending", "active", "past_due", "non_renewing"] },
      });
      if (!subscription) return;

      subscription.providerSubscriptionCode = event.subscriptionCode;
      if (event.customerCode) {
        subscription.providerCustomerCode = event.customerCode;
      }
      if (
        event.nextPaymentAt &&
        event.nextPaymentAt > new Date() &&
        subscription.status !== "pending" &&
        (!subscription.currentPeriodEnd ||
          event.nextPaymentAt > subscription.currentPeriodEnd)
      ) {
        subscription.currentPeriodEnd = event.nextPaymentAt;
      }
      await subscription.save();
      return;
    }
    case "subscription.payment_failed":
      await subscriptionModel.updateOne(
        {
          provider: provider.name,
          providerSubscriptionCode: event.subscriptionCode,
          status: { $in: ["active", "past_due"] },
        },
        { $set: { status: "past_due" } },
      );
      return;
    case "subscription.non_renewing":
    case "subscription.disabled": {
      const subscription = await subscriptionModel.findOne({
        provider: provider.name,
        providerSubscriptionCode: event.subscriptionCode,
      });
      if (!subscription) return;

      const remainsPaid =
        subscription.currentPeriodEnd !== undefined &&
        subscription.currentPeriodEnd > new Date();
      subscription.willRenew = false;
      subscription.status = remainsPaid ? "non_renewing" : "expired";
      await subscription.save();
      return;
    }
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
