export const BILLING_PLAN_IDS = ["monthly", "six-months", "annual"] as const;
export type BillingPlanId = (typeof BILLING_PLAN_IDS)[number];
export type PaymentProviderName = string;

export const TRIAL_DAYS = 7;

export const SUBSCRIPTION_STATUSES = [
  "pending",
  "trialing",
  "active",
  "past_due",
  "non_renewing",
  "expired",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const BILLING_PLANS: Record<
  BillingPlanId,
  {
    amount: number;
    currency: "NGN";
    interval: "monthly" | "biannually" | "annually";
    months: number;
    label: string;
    billingPeriod: string;
    savingsLabel?: string;
  }
> = {
  monthly: {
    amount: 500_000,
    currency: "NGN",
    interval: "monthly",
    months: 1,
    label: "Monthly",
    billingPeriod: "Billed every month",
  },
  "six-months": {
    amount: 2_700_000,
    currency: "NGN",
    interval: "biannually",
    months: 6,
    label: "Every 6 months",
    billingPeriod: "Billed once every 6 months",
  },
  annual: {
    amount: 4_800_000,
    currency: "NGN",
    interval: "annually",
    months: 12,
    label: "Yearly",
    billingPeriod: "Billed once every 12 months",
    savingsLabel: "20% off",
  },
};

export type ProviderPaymentEvent =
  | {
      type: "payment.succeeded";
      reference: string;
      amount: number;
      currency: string;
      paidAt: Date;
      /** Plan attached to the charge, when the provider includes one. */
      planId?: BillingPlanId;
      subscriptionCode?: string;
      customerCode?: string;
      customerEmail?: string;
      nextPaymentAt?: Date;
    }
  | {
      type: "subscription.created";
      subscriptionCode: string;
      customerCode?: string;
      customerEmail?: string;
      nextPaymentAt?: Date;
    }
  | {
      type: "subscription.payment_failed";
      subscriptionCode: string;
    }
  | {
      type: "subscription.non_renewing";
      subscriptionCode: string;
    }
  | {
      type: "subscription.disabled";
      subscriptionCode: string;
    }
  | {
      /**
       * A customer disputed a payment. Ownashop only acts on disputes for
       * trader invoice payments; own subscriptions are our own chargebacks.
       */
      type: "dispute.updated";
      stage: "opened" | "reminded" | "resolved";
      disputeId: string;
      reference: string;
      status: string;
      resolution?: string;
      transactionStatus?: string;
      amountKobo: number;
      refundAmountKobo?: number;
      reason?: string;
      openedAt?: Date;
      dueAt?: Date;
    };

export type SubscriptionCheckoutStatus =
  | "pending"
  | "succeeded"
  | "failed";
