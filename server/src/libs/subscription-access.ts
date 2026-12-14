import type { SubscriptionStatus } from "../types/subscription.js";

/** The subscription service reports `none` when a tenant has no subscription. */
export type SubscriptionGateStatus = SubscriptionStatus | "none";

const WRITE_ALLOWED_STATUSES: readonly SubscriptionGateStatus[] = [
  "trialing",
  "active",
  "non_renewing",
  "past_due",
];

/**
 * Whether a tenant may perform subscription-gated writes.
 *
 * Before the first plan exists, onboarding still needs its setup writes
 * (creating the store and the first product); the plan is chosen at the final
 * onboarding step. A user who has never subscribed and has not finished
 * onboarding is therefore allowed through, while every lapsed subscription
 * stays blocked.
 */
export const canWriteWithSubscription = (
  status: SubscriptionGateStatus,
  isOnboarded: boolean | undefined,
): boolean =>
  WRITE_ALLOWED_STATUSES.includes(status) ||
  (status === "none" && isOnboarded === false);
