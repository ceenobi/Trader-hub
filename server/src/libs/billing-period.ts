export const addBillingPeriod = (from: Date, months: number): Date => {
  if (!Number.isInteger(months) || months < 1) {
    throw new RangeError("Billing period must be a positive whole number of months.");
  }

  const result = new Date(from);
  const dayOfMonth = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDayOfMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(dayOfMonth, lastDayOfMonth));
  return result;
};

export const getNextPeriodEnd = (
  paidAt: Date,
  nextPaymentAt: Date | undefined,
  currentPeriodEnd: Date | undefined,
  months: number,
): Date => {
  if (nextPaymentAt && nextPaymentAt > paidAt) return nextPaymentAt;
  const start =
    currentPeriodEnd && currentPeriodEnd > paidAt ? currentPeriodEnd : paidAt;
  return addBillingPeriod(start, months);
};
