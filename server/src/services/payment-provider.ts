import type {
  BillingPlanId,
  PaymentProviderName,
  ProviderPaymentEvent,
} from "../types/subscription.js";

export type InitializeSubscriptionInput = {
  email: string;
  planId: BillingPlanId;
  reference: string;
  callbackUrl: string;
  paymentId: string;
};

export type InitializedSubscriptionCheckout = {
  authorizationUrl: string;
  reference: string;
};

export class PaymentInitializationError extends Error {
  constructor(
    message: string,
    readonly outcome: "rejected" | "uncertain",
  ) {
    super(message);
    this.name = "PaymentInitializationError";
  }
}

export class PaymentVerificationError extends Error {
  constructor(
    message: string,
    readonly outcome: "not_found" | "uncertain",
  ) {
    super(message);
    this.name = "PaymentVerificationError";
  }
}

export type VerifiedTransaction = {
  reference: string;
  status: string;
  amount: number;
  currency: string;
  paidAt: Date;
  subscriptionCode?: string;
  customerCode?: string;
  customerEmail?: string;
  nextPaymentAt?: Date;
  authorizationUrl?: string;
};

export interface PaymentProvider {
  readonly name: PaymentProviderName;
  isConfiguredForPlan(planId: BillingPlanId): boolean;
  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean;
  initializeSubscription(
    input: InitializeSubscriptionInput,
  ): Promise<InitializedSubscriptionCheckout>;
  verifyTransaction(reference: string): Promise<VerifiedTransaction>;
  normalizeWebhookEvent(event: unknown): ProviderPaymentEvent | null;
}
