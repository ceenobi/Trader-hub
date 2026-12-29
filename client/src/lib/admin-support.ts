import { isStaffSession } from "@/lib/admin";
import type {
  AdminEmailFailureItem,
  AdminSubscriptionStatus,
  AdminSupportAction,
  AdminSupportRequest,
  AdminWebhookEventItem,
  IUser,
} from "@/types";

/** Mirrors server `TRIAL_DAYS` so drift hints match the reconcile rule. */
const TRIAL_DAYS = 7;

export type AdminSupportActionConfig = {
  action: AdminSupportAction;
  confirmation: string;
  destructive: boolean;
  dialogTitle: string;
  consequences: string;
  reasonHint: string;
  submitLabel: string;
  pendingLabel: string;
  fallbackError: string;
};

export type AdminSupportTarget =
  | { action: "retry-webhook"; eventId: string }
  | { action: "retry-email"; emailId: string }
  | { action: "reconcile-subscription"; tenantId: string }
  | { action: "apply-subscription-payment"; tenantId: string };

/** API path for a support action, with the target id encoded. */
export const adminSupportActionPath = (target: AdminSupportTarget): string => {
  switch (target.action) {
    case "retry-webhook":
      return `/admin/webhook-events/${encodeURIComponent(target.eventId)}/retry`;
    case "retry-email":
      return `/admin/email-queue/${encodeURIComponent(target.emailId)}/retry`;
    case "reconcile-subscription":
      return `/admin/businesses/${encodeURIComponent(target.tenantId)}/subscription/reconcile`;
    case "apply-subscription-payment":
      return `/admin/businesses/${encodeURIComponent(target.tenantId)}/subscription/apply-payment`;
  }
};

export const ADMIN_SUPPORT_ACTIONS: Record<
  AdminSupportAction,
  AdminSupportActionConfig
> = {
  "retry-webhook": {
    action: "retry-webhook",
    confirmation: "RETRY",
    destructive: false,
    dialogTitle: "Retry failed webhook delivery?",
    consequences:
      "Replays this failed charge.success delivery from the pending local payment it references. No provider API is called and no request is sent to Paystack. The existing idempotent processor updates local payment state at most once without cancelling workflows, sending receipts, creating notifications or recording analytics; if the payment was already processed this is a safe no-op.",
    reasonHint:
      "Required. Do not include customer details, secrets or payment references.",
    submitLabel: "Retry delivery locally",
    pendingLabel: "Retrying…",
    fallbackError: "Could not retry this webhook delivery.",
  },
  "retry-email": {
    action: "retry-email",
    confirmation: "RETRY",
    destructive: false,
    dialogTitle: "Retry failed email?",
    consequences:
      "Returns this failed email to the normal queue path. Nothing is sent from this action; the email cron claims and delivers it on its next run. Recipient, subject and body are never shown or returned.",
    reasonHint:
      "Required. Do not include recipients, email content or secrets.",
    submitLabel: "Retry email",
    pendingLabel: "Retrying…",
    fallbackError: "Could not retry this email.",
  },
  "reconcile-subscription": {
    action: "reconcile-subscription",
    confirmation: "RECONCILE",
    destructive: false,
    dialogTitle: "Reconcile subscription status?",
    consequences:
      "Derives the subscription status from its stored local dates (period end, trial dates and renewal flag) and repairs a missing trial end derived from the trial start. No provider API is called and no workflow is cancelled. Already-consistent subscriptions are left unchanged.",
    reasonHint:
      "Required. Do not include customer personal data or secrets.",
    submitLabel: "Reconcile status with dates",
    pendingLabel: "Reconciling…",
    fallbackError: "Could not reconcile this subscription.",
  },
  "apply-subscription-payment": {
    action: "apply-subscription-payment",
    confirmation: "APPLY",
    destructive: false,
    dialogTitle: "Re-apply latest succeeded payment?",
    consequences:
      "Restores the subscription's plan, paid status, period end and last payment reference from the latest succeeded local subscription payment that still covers today. No provider API is called. Only a subscription currently marked non-renewing stays non-renewing; cancelled trials and expired rows with a covering payment return to active and renewing. If the subscription already matches, nothing changes.",
    reasonHint:
      "Required. Do not include customer personal data or secrets.",
    submitLabel: "Re-apply latest payment",
    pendingLabel: "Applying…",
    fallbackError: "Could not apply the latest subscription payment.",
  },
};

/**
 * Only super_admin platform staff may run support actions. Tenant members are
 * never staff, even if they hold a staff role, and `admin` stays read-only.
 */
export const canManageSupportActions = (
  session: Pick<IUser, "role" | "tenantId"> | null | undefined,
): boolean =>
  Boolean(
    session && session.role === "super_admin" && isStaffSession(session),
  );

export type AdminSupportFormValues = {
  reason?: string;
  confirmation: string;
};

/**
 * Builds the mutation body: the reason is always required for support
 * actions, trimmed so the server never receives surrounding whitespace.
 */
export const buildAdminSupportRequest = (
  values: AdminSupportFormValues,
): AdminSupportRequest => ({
  reason: (values.reason ?? "").trim(),
  confirmation: values.confirmation,
});

/**
 * A webhook delivery is locally retryable only when it failed, is the one
 * payment event whose fields are stored, and carries a reference.
 */
export const isWebhookEventRetryable = (
  item: Pick<AdminWebhookEventItem, "outcome" | "eventType" | "reference">,
): boolean =>
  item.outcome === "error" &&
  item.eventType === "charge.success" &&
  typeof item.reference === "string" &&
  item.reference.length > 0;

/** Short read-only note for rows that cannot be replayed locally. */
export const webhookRetryNote = (
  item: Pick<AdminWebhookEventItem, "outcome" | "eventType" | "reference">,
): string => {
  if (item.outcome !== "error") return "Not failed";
  if (item.eventType !== "charge.success") return "Provider replay only";
  if (!item.reference) return "No reference recorded";
  return "";
};

export type EmailRetryMode = "requeued" | "retry_now";

/** Dead failures are requeued; failures with attempts left become due now. */
export const emailRetryMode = (
  failure: Pick<AdminEmailFailureItem, "retryCount" | "maxRetries">,
): EmailRetryMode =>
  failure.retryCount >= failure.maxRetries ? "requeued" : "retry_now";

export type EmailRetryCopy = {
  mode: EmailRetryMode;
  dialogTitle: string;
  consequences: string;
  submitLabel: string;
  pendingLabel: string;
};

export const emailRetryCopy = (
  failure: Pick<AdminEmailFailureItem, "retryCount" | "maxRetries">,
): EmailRetryCopy => {
  const mode = emailRetryMode(failure);
  if (mode === "requeued") {
    return {
      mode,
      dialogTitle: "Requeue permanently failed email?",
      consequences:
        "This email used all its retry attempts. It returns to the queue with a fresh retry budget and the email cron delivers it on a later run. Nothing is sent from this action, and recipient, subject and body are never shown or returned.",
      submitLabel: "Requeue email",
      pendingLabel: "Requeuing…",
    };
  }
  return {
    mode,
    dialogTitle: "Make failed email due now?",
    consequences:
      "This email still has retry attempts left. It is marked due for the next cron run without changing its attempt count. Nothing is sent from this action, and recipient, subject and body are never shown or returned.",
    submitLabel: "Make due now",
    pendingLabel: "Marking due…",
  };
};

type SubscriptionDriftInput = {
  status: AdminSubscriptionStatus;
  currentPeriodEnd?: string | null;
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  willRenew?: boolean | null;
};

const parseDate = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const deriveTrialEnd = (startedAt: Date): Date => {
  const end = new Date(startedAt.getTime());
  end.setUTCDate(end.getUTCDate() + TRIAL_DAYS);
  return end;
};

/**
 * Client-side mirror of the server reconcile rule: does the stored status
 * disagree with the stored local dates (or a trialing row lack a trial end
 * that can be derived from its start)?
 */
export const isSubscriptionStatusDrifted = (
  subscription: SubscriptionDriftInput,
  now: Date = new Date(),
): boolean => {
  const nowMs = now.getTime();
  const periodEnd = parseDate(subscription.currentPeriodEnd);
  const trialEnd = parseDate(subscription.trialEndsAt);
  const periodIsFuture = Boolean(periodEnd && periodEnd.getTime() > nowMs);
  const trialIsFuture = Boolean(trialEnd && trialEnd.getTime() > nowMs);

  switch (subscription.status) {
    case "pending":
      return false;
    case "trialing":
      // A trialing row with no stored end is always repaired: the server
      // either derives a current end from trialStartedAt or expires it.
      if (!trialEnd) return true;
      return !trialIsFuture;
    case "active":
    case "past_due":
    case "non_renewing":
      return !periodIsFuture;
    case "expired":
      return (
        periodIsFuture ||
        trialIsFuture
      );
  }
};

/**
 * The status reconcile would move this subscription to, or null when it is
 * already consistent. Used only for the read-only hint; the server owns the
 * actual repair.
 */
export const reconciledSubscriptionStatus = (
  subscription: SubscriptionDriftInput,
  now: Date = new Date(),
): AdminSubscriptionStatus | null => {
  const nowMs = now.getTime();
  const periodEnd = parseDate(subscription.currentPeriodEnd);
  const trialStart = parseDate(subscription.trialStartedAt);
  const trialEnd = parseDate(subscription.trialEndsAt);
  const periodIsFuture = Boolean(periodEnd && periodEnd.getTime() > nowMs);
  const trialIsFuture = Boolean(trialEnd && trialEnd.getTime() > nowMs);

  let next: AdminSubscriptionStatus = subscription.status;
  switch (subscription.status) {
    case "pending":
      return null;
    case "trialing": {
      const effectiveEnd =
        trialEnd ?? (trialStart ? deriveTrialEnd(trialStart) : null);
      next =
        effectiveEnd && effectiveEnd.getTime() > nowMs ? "trialing" : "expired";
      break;
    }
    case "active":
    case "past_due":
    case "non_renewing":
      next = periodIsFuture ? subscription.status : "expired";
      break;
    case "expired":
      if (periodIsFuture) {
        next = subscription.willRenew === false ? "non_renewing" : "active";
      } else if (trialIsFuture) {
        next = "trialing";
      }
      break;
  }

  return next !== subscription.status ? next : null;
};
