const DAY_MS = 24 * 60 * 60 * 1000;

export const TRIAL_REMINDER_DAYS = 2;
export const DUNNING_ATTEMPT_DAYS = [1, 3, 5] as const;
export const INVOICE_REMINDER_DAYS = [3, 7] as const;

type SubscriptionLike = {
  status: string;
  trialEndsAt?: Date | null;
  cancelledAt?: Date | null;
};

type InvoiceLike = {
  status: string;
  balanceKobo: number;
};

/**
 * The reminder goes out once the trial is within two days of ending but has
 * not ended yet, and only while it is still trialing (paying changes status).
 */
export const trialReminderDue = (
  subscription: SubscriptionLike,
  now: Date,
): boolean => {
  if (
    subscription.status !== "trialing" ||
    !subscription.trialEndsAt ||
    subscription.cancelledAt
  ) {
    return false;
  }
  const remaining = subscription.trialEndsAt.getTime() - now.getTime();
  return remaining > 0 && remaining <= TRIAL_REMINDER_DAYS * DAY_MS;
};

export const trialEnded = (
  subscription: SubscriptionLike,
  now: Date,
): boolean =>
  subscription.status === "trialing" &&
  !subscription.cancelledAt &&
  Boolean(subscription.trialEndsAt) &&
  subscription.trialEndsAt!.getTime() <= now.getTime();

/** Dunning only continues while the renewal is still unpaid. */
export const dunningShouldContinue = (
  subscription: SubscriptionLike,
): boolean => subscription.status === "past_due";

/** A bill is reminder-worthy while it is open and still has a balance. */
export const invoiceReminderDue = (
  invoice: InvoiceLike,
  now: Date,
): boolean => {
  void now;
  return (
    (invoice.status === "sent" || invoice.status === "partial") &&
    invoice.balanceKobo > 0
  );
};

export const reminderDaysToLabel = (days: number): string =>
  `${days} day${days === 1 ? "" : "s"}`;
