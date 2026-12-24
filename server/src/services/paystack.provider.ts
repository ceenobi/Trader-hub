import axios from "axios";
import { env } from "../config/keys.js";
import {
  getPaymentInitializationOutcome,
  getPaymentVerificationOutcome,
} from "../libs/payment-initialization.js";
import { verifyPaystackWebhookSignature } from "../libs/paystack-webhook-signature.js";
import { BILLING_PLANS, type BillingPlanId, type ProviderPaymentEvent } from "../types/subscription.js";
import {
  PaymentInitializationError,
  PaymentVerificationError,
} from "./payment-provider.js";
import type {
  InitializeSubscriptionInput,
  InitializedSubscriptionCheckout,
  PaymentProvider,
  VerifiedTransaction,
} from "./payment-provider.js";

type PaystackResponse<TData> = {
  status: boolean;
  message: string;
  data: TData;
};

type PaystackCheckoutData = {
  authorization_url: string;
  reference: string;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

const getRecord = (
  value: Record<string, unknown> | null,
  key: string,
): Record<string, unknown> | null => asRecord(value?.[key]);

const getString = (
  value: Record<string, unknown> | null,
  key: string,
): string | undefined => {
  const field = value?.[key];
  return typeof field === "string" && field.length > 0 ? field : undefined;
};

const getNumber = (
  value: Record<string, unknown> | null,
  key: string,
): number | undefined => {
  const field = value?.[key];
  if (typeof field === "number" && Number.isFinite(field)) return field;
  if (typeof field === "string" && field.trim() && Number.isFinite(Number(field))) {
    return Number(field);
  }
  return undefined;
};

const getDate = (
  value: Record<string, unknown> | null,
  key: string,
): Date | undefined => {
  const field = value?.[key];
  if (typeof field !== "string" && typeof field !== "number") return undefined;
  const date = new Date(field);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

const planCodeFor = (planId: BillingPlanId): string | undefined => {
  const codes: Record<BillingPlanId, string | undefined> = {
    monthly: env.PAYSTACK_PLAN_MONTHLY,
    "six-months": env.PAYSTACK_PLAN_SIX_MONTHS,
    annual: env.PAYSTACK_PLAN_ANNUAL,
  };
  return codes[planId];
};

const planIdForCode = (planCode: string | undefined): BillingPlanId | undefined => {
  if (!planCode) return undefined;
  return (Object.keys(BILLING_PLANS) as BillingPlanId[]).find(
    (planId) => planCodeFor(planId) === planCode,
  );
};

const readPlanCode = (data: Record<string, unknown> | null): string | undefined =>
  getString(data, "plan") ??
  getString(getRecord(data, "plan"), "plan_code") ??
  getString(getRecord(data, "plan_object"), "plan_code");

const providerErrorMessage = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const response = asRecord(error.response?.data);
    const message = getString(response, "message");
    return message ?? "Paystack could not complete the request.";
  }
  return error instanceof Error
    ? error.message
    : "Paystack could not complete the request.";
};

const readSubscriptionDetails = (
  data: Record<string, unknown> | null,
) => {
  const subscription =
    getRecord(data, "subscription") ?? getRecord(data, "plan_object");
  return {
    subscriptionCode:
      getString(subscription, "subscription_code") ??
      getString(data, "subscription_code"),
    nextPaymentAt:
      getDate(subscription, "next_payment_date") ??
      getDate(data, "next_payment_date"),
  };
};

const toPaymentEvent = (
  data: Record<string, unknown> | null,
): Extract<ProviderPaymentEvent, { type: "payment.succeeded" }> | null => {
  const reference = getString(data, "reference");
  const amount = getNumber(data, "amount");
  const currency = getString(data, "currency");
  if (!reference || amount === undefined || !currency) return null;

  const customer = getRecord(data, "customer");
  const subscription = readSubscriptionDetails(data);
  const planId = planIdForCode(readPlanCode(data));
  return {
    type: "payment.succeeded",
    reference,
    amount,
    currency,
    paidAt: getDate(data, "paid_at") ?? new Date(),
    customerEmail: getString(customer, "email"),
    customerCode:
      getString(customer, "customer_code") ??
      getString(data, "customer_code"),
    ...(planId && { planId }),
    ...subscription,
  };
};

class PaystackProvider implements PaymentProvider {
  readonly name = "paystack" as const;
  private readonly baseUrl = "https://api.paystack.co";
  private readonly requestTimeoutMs = 15_000;

  isConfiguredForPlan(planId: BillingPlanId): boolean {
    return Boolean(env.PAYSTACK_SECRET_KEY && planCodeFor(planId));
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
    if (!env.PAYSTACK_SECRET_KEY) {
      return false;
    }

    return verifyPaystackWebhookSignature(
      rawBody,
      signature,
      env.PAYSTACK_SECRET_KEY,
    );
  }

  async initializeSubscription(
    input: InitializeSubscriptionInput,
  ): Promise<InitializedSubscriptionCheckout> {
    const secret = env.PAYSTACK_SECRET_KEY;
    const planCode = planCodeFor(input.planId);
    if (!secret || !planCode) {
      throw new Error("Paystack is not configured for the selected plan.");
    }

    const plan = BILLING_PLANS[input.planId];
    try {
      const response = await axios.post<PaystackResponse<PaystackCheckoutData>>(
        `${this.baseUrl}/transaction/initialize`,
        {
          email: input.email,
          amount: String(plan.amount),
          currency: plan.currency,
          plan: planCode,
          reference: input.reference,
          callback_url: input.callbackUrl,
          metadata: {
            paymentId: input.paymentId,
            planId: input.planId,
          },
        },
        {
          headers: {
            Authorization: `Bearer ${secret}`,
            "Content-Type": "application/json",
          },
          timeout: this.requestTimeoutMs,
        },
      );

      if (!response.data.status) {
        throw new PaymentInitializationError(
          response.data.message || "Paystack rejected the checkout request.",
          "rejected",
        );
      }
      if (!response.data.data.authorization_url) {
        throw new PaymentInitializationError(
          "Paystack returned no checkout URL.",
          "uncertain",
        );
      }

      return {
        authorizationUrl: response.data.data.authorization_url,
        reference: response.data.data.reference,
      };
    } catch (error) {
      if (error instanceof PaymentInitializationError) throw error;

      const responseStatus = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;
      const message = providerErrorMessage(error);

      throw new PaymentInitializationError(
        message,
        getPaymentInitializationOutcome(responseStatus, message),
      );
    }
  }

  /**
   * Invoice checkout: card and bank transfer, no plan attached. With a
   * subaccount the trader's share settles straight to their bank account and
   * Ownashop never holds the money; the trader bears the Paystack fee.
   */
  async initializeInvoicePayment(input: {
    email: string;
    amountKobo: number;
    reference: string;
    callbackUrl: string;
    metadata: Record<string, unknown>;
    subaccountCode?: string;
  }): Promise<{ authorizationUrl: string; reference: string }> {
    const secret = env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      throw new PaymentInitializationError(
        "Paystack is not configured.",
        "uncertain",
      );
    }

    try {
      const response = await axios.post<PaystackResponse<PaystackCheckoutData>>(
        `${this.baseUrl}/transaction/initialize`,
        {
          email: input.email,
          amount: String(input.amountKobo),
          currency: "NGN",
          reference: input.reference,
          callback_url: input.callbackUrl,
          channels: ["card", "bank_transfer"],
          metadata: input.metadata,
          ...(input.subaccountCode && {
            subaccount: input.subaccountCode,
            bearer: "subaccount",
          }),
        },
        {
          headers: {
            Authorization: `Bearer ${secret}`,
            "Content-Type": "application/json",
          },
          timeout: this.requestTimeoutMs,
        },
      );

      if (!response.data.status || !response.data.data.authorization_url) {
        throw new PaymentInitializationError(
          response.data.message || "Paystack rejected the checkout request.",
          "rejected",
        );
      }

      return {
        authorizationUrl: response.data.data.authorization_url,
        reference: response.data.data.reference,
      };
    } catch (error) {
      if (error instanceof PaymentInitializationError) throw error;
      const responseStatus = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;
      const message = providerErrorMessage(error);
      throw new PaymentInitializationError(
        message,
        getPaymentInitializationOutcome(responseStatus, message),
      );
    }
  }

  /**
   * Reads the subscription's email token, which Paystack requires to enable
   * or disable a subscription.
   */
  private async getSubscriptionEmailToken(
    subscriptionCode: string,
  ): Promise<{ secret: string; emailToken: string }> {
    const secret = env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      throw new Error("Paystack is not configured.");
    }
    const details = await axios.get<
      PaystackResponse<Record<string, unknown>>
    >(
      `${this.baseUrl}/subscription/${encodeURIComponent(subscriptionCode)}`,
      {
        headers: { Authorization: `Bearer ${secret}` },
        timeout: this.requestTimeoutMs,
      },
    );
    const emailToken = getString(details.data.data, "email_token");
    if (!details.data.status || !emailToken) {
      throw new Error(
        details.data.message ||
          "Paystack did not return the subscription email token.",
      );
    }
    return { secret, emailToken };
  }

  private async setSubscriptionEnabled(
    subscriptionCode: string,
    enabled: boolean,
  ): Promise<void> {
    const { secret, emailToken } = await this.getSubscriptionEmailToken(
      subscriptionCode,
    );
    const action = enabled ? "enable" : "disable";
    const response = await axios.post<
      PaystackResponse<Record<string, unknown>>
    >(
      `${this.baseUrl}/subscription/${action}`,
      { code: subscriptionCode, token: emailToken },
      {
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json",
        },
        timeout: this.requestTimeoutMs,
      },
    );
    if (!response.data.status) {
      throw new Error(
        response.data.message ||
          `Paystack could not ${action} the subscription.`,
      );
    }
  }

  /** Stops a Paystack subscription from renewing. */
  async disableSubscription(subscriptionCode: string): Promise<void> {
    await this.setSubscriptionEnabled(subscriptionCode, false);
  }

  /** Resumes a disabled Paystack subscription so it renews again. */
  async enableSubscription(subscriptionCode: string): Promise<void> {
    await this.setSubscriptionEnabled(subscriptionCode, true);
  }

  /**
   * Creates Paystack's hosted subscription management link, where the customer
   * can update their card or cancel the subscription. Only https links are
   * accepted so a malformed provider response cannot redirect elsewhere.
   */
  async getSubscriptionManageLink(subscriptionCode: string): Promise<string> {
    const secret = env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      throw new Error("Paystack is not configured.");
    }
    const response = await axios.get<
      PaystackResponse<Record<string, unknown>>
    >(
      `${this.baseUrl}/subscription/${encodeURIComponent(subscriptionCode)}/manage/link`,
      {
        headers: { Authorization: `Bearer ${secret}` },
        timeout: this.requestTimeoutMs,
      },
    );
    const link = getString(response.data.data, "link");
    if (!response.data.status || !link) {
      throw new Error(
        response.data.message ||
          "Paystack did not return a subscription management link.",
      );
    }
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      throw new Error("Paystack returned an invalid subscription link.");
    }
    if (url.protocol !== "https:") {
      throw new Error("Paystack returned an insecure subscription link.");
    }
    return url.toString();
  }

  /** Nigerian banks for the payout-account picker. */
  async listBanks(currency = "NGN"): Promise<Array<{ name: string; code: string }>> {
    const secret = env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new Error("Paystack is not configured.");

    const response = await axios.get<
      PaystackResponse<Array<{ name: string; code: string }>>
    >(`${this.baseUrl}/bank?currency=${encodeURIComponent(currency)}`, {
      headers: { Authorization: `Bearer ${secret}` },
      timeout: this.requestTimeoutMs,
    });
    if (!response.data.status) {
      throw new Error(response.data.message || "Paystack could not list banks.");
    }
    return (response.data.data ?? []).map((bank) => ({
      name: bank.name,
      code: bank.code,
    }));
  }

  /** Resolves the official account name for a bank code + account number. */
  async resolveAccount(
    accountNumber: string,
    bankCode: string,
  ): Promise<string> {
    const secret = env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new Error("Paystack is not configured.");

    const response = await axios.get<
      PaystackResponse<Record<string, unknown>>
    >(
      `${this.baseUrl}/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
      {
        headers: { Authorization: `Bearer ${secret}` },
        timeout: this.requestTimeoutMs,
      },
    );
    const accountName = getString(response.data.data, "account_name");
    if (!response.data.status || !accountName) {
      throw new Error(
        response.data.message ||
          "Paystack could not resolve this account. Check the bank and number.",
      );
    }
    return accountName;
  }

  /**
   * Creates or refreshes the settlement subaccount for a trader's bank
   * account, returning the code stored on the tenant. Customer payments for
   * invoices then settle to the trader directly.
   */
  async ensureSubaccount(input: {
    subaccountCode?: string;
    businessName: string;
    bankCode: string;
    accountNumber: string;
    percentageCharge: number;
  }): Promise<string> {
    const secret = env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new Error("Paystack is not configured.");
    const headers = {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    };
    const payload = {
      business_name: input.businessName,
      bank_code: input.bankCode,
      account_number: input.accountNumber,
      percentage_charge: input.percentageCharge,
    };

    if (input.subaccountCode) {
      try {
        const updated = await axios.put<
          PaystackResponse<Record<string, unknown>>
        >(
          `${this.baseUrl}/subaccount/${encodeURIComponent(input.subaccountCode)}`,
          payload,
          { headers, timeout: this.requestTimeoutMs },
        );
        const code = getString(updated.data.data, "subaccount_code");
        if (updated.data.status && code) return code;
      } catch {
        // The stored subaccount may be gone; create a fresh one below.
      }
    }

    const created = await axios.post<PaystackResponse<Record<string, unknown>>>(
      `${this.baseUrl}/subaccount`,
      payload,
      { headers, timeout: this.requestTimeoutMs },
    );
    const code = getString(created.data.data, "subaccount_code");
    if (!created.data.status || !code) {
      throw new Error(
        created.data.message ||
          "Paystack could not create a settlement account for this bank account.",
      );
    }
    return code;
  }

  async verifyTransaction(reference: string): Promise<VerifiedTransaction> {    const secret = env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      throw new PaymentVerificationError(
        "Paystack is not configured.",
        "uncertain",
      );
    }

    try {
      const response = await axios.get<
        PaystackResponse<Record<string, unknown>>
      >(`${this.baseUrl}/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${secret}` },
        timeout: this.requestTimeoutMs,
      });

      if (!response.data.status) {
        const message =
          response.data.message || "Paystack could not verify the payment.";
        throw new PaymentVerificationError(
          message,
          getPaymentVerificationOutcome(undefined, message),
        );
      }

      const data = response.data.data;
      const paymentEvent = toPaymentEvent(data);
      if (!paymentEvent) {
        throw new PaymentVerificationError(
          "Paystack returned incomplete payment details.",
          "uncertain",
        );
      }

      return {
        ...paymentEvent,
        status: getString(data, "status") ?? "unknown",
        authorizationUrl: getString(data, "authorization_url"),
      };
    } catch (error) {
      if (error instanceof PaymentVerificationError) throw error;

      const responseStatus = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;
      const message = providerErrorMessage(error);
      throw new PaymentVerificationError(
        message,
        getPaymentVerificationOutcome(responseStatus, message),
      );
    }
  }

  normalizeWebhookEvent(event: unknown): ProviderPaymentEvent | null {
    const payload = asRecord(event);
    const data = getRecord(payload, "data");
    const eventType = getString(payload, "event");
    if (!data || !eventType) return null;

    if (eventType === "charge.success") {
      return toPaymentEvent(data);
    }

    // Chargebacks: charge.dispute.create / .remind / .resolve. The amount that
    // matters is the one that was actually collected, which lives on the
    // transaction, not on the dispute itself.
    if (eventType.startsWith("charge.dispute.")) {
      const stage =
        eventType === "charge.dispute.create"
          ? "opened"
          : eventType === "charge.dispute.remind"
            ? "reminded"
            : eventType === "charge.dispute.resolve"
              ? "resolved"
              : null;
      if (!stage) return null;

      const transaction = getRecord(data, "transaction");
      const reference =
        getString(transaction, "reference") ??
        getString(data, "transaction_reference");
      const disputeId =
        getString(data, "id") ?? getNumber(data, "id")?.toString();
      if (!reference || !disputeId) return null;

      return {
        type: "dispute.updated",
        stage,
        disputeId,
        reference,
        status: getString(data, "status") ?? "pending",
        resolution: getString(data, "resolution"),
        transactionStatus: getString(transaction, "status"),
        amountKobo:
          getNumber(transaction, "amount") ?? getNumber(data, "amount") ?? 0,
        refundAmountKobo: getNumber(data, "refund_amount"),
        reason: getString(data, "reason") ?? getString(data, "note"),
        openedAt: getDate(data, "created_at") ?? getDate(data, "createdAt"),
        dueAt: getDate(data, "due_at") ?? getDate(data, "dueAt"),
      };
    }

    if (eventType === "invoice.update") {
      const invoiceStatus = getString(data, "status");
      if (invoiceStatus !== "success" && invoiceStatus !== "paid") return null;

      const transaction = getRecord(data, "transaction");
      const paymentData = {
        ...data,
        ...transaction,
        reference:
          getString(transaction, "reference") ??
          getString(data, "transaction_reference"),
        amount: getNumber(transaction, "amount") ?? getNumber(data, "amount"),
        currency: getString(transaction, "currency") ?? getString(data, "currency"),
      };
      return toPaymentEvent(paymentData);
    }

    const subscription = getRecord(data, "subscription");
    const subscriptionCode =
      getString(subscription, "subscription_code") ??
      getString(data, "subscription_code");
    if (!subscriptionCode) return null;

    const customer = getRecord(data, "customer");
    const common = {
      subscriptionCode,
      customerCode: getString(customer, "customer_code"),
      customerEmail: getString(customer, "email"),
      nextPaymentAt:
        getDate(subscription, "next_payment_date") ??
        getDate(data, "next_payment_date"),
    };

    switch (eventType) {
      case "subscription.create":
        return { type: "subscription.created", ...common };
      case "invoice.payment_failed":
        return { type: "subscription.payment_failed", subscriptionCode };
      case "subscription.not_renew":
        return { type: "subscription.non_renewing", subscriptionCode };
      case "subscription.disable":
        return { type: "subscription.disabled", subscriptionCode };
      default:
        return null;
    }
  }
}

export const paystackProvider = new PaystackProvider();
