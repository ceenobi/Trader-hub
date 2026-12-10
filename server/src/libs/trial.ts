import { TRIAL_DAYS } from "../types/subscription.js";

/**
 * Calculate the end of a free trial in UTC. Keeping this pure makes the
 * 7-day rule testable without touching the clock or the database.
 */
export const getTrialEndsAt = (
  startedAt: Date = new Date(),
  days: number = TRIAL_DAYS,
): Date => {
  const endsAt = new Date(startedAt.getTime());
  endsAt.setUTCDate(endsAt.getUTCDate() + days);
  return endsAt;
};
