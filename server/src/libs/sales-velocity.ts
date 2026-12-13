import { startOfLagosDay } from "./payment-metrics.js";

const DAY_MS = 86_400_000;

/** Longest sales history a velocity estimate looks at. */
export const VELOCITY_WINDOW_DAYS = 30;

/** History shorter than a week is too noisy to turn into a daily rate. */
export const MIN_VELOCITY_WINDOW_DAYS = 7;

/** Fewer units than this in the window also means "too few sales to judge". */
export const MIN_VELOCITY_UNITS = 3;

export type VelocityBasis = "velocity" | "no_sales" | "too_few_sales";

export type VelocityEstimate = {
  /** Days of history the rate was measured over (capped at the window). */
  windowDays: number;
  unitsSold: number;
  /** Units per day; 0 when there is no trustworthy rate. */
  perDay: number;
  /**
   * Whole days of stock left at the current rate, `0` when already out, and
   * `null` when there is no rate to divide by (a trader cannot act on "N days"
   * computed from two sales).
   */
  daysOfStockLeft: number | null;
  basis: VelocityBasis;
};

/** Start of the sales-history window, as a UTC instant at Lagos midnight. */
export const velocityWindowStart = (now = new Date()): Date =>
  new Date(
    startOfLagosDay(now).getTime() - (VELOCITY_WINDOW_DAYS - 1) * DAY_MS,
  );

/**
 * Days of history actually available. A product created last week has been
 * sellable for a week, so dividing its sales by 30 would understate how fast
 * it is moving (and hide a product that is about to run out).
 */
export const availableWindowDays = (
  createdAt: Date | undefined,
  now = new Date(),
): number => {
  if (!createdAt) return 1;
  const days = Math.ceil((now.getTime() - createdAt.getTime()) / DAY_MS);
  return Math.min(VELOCITY_WINDOW_DAYS, Math.max(1, days));
};

export const estimateVelocity = ({
  unitsSold,
  quantity,
  windowDays,
}: {
  unitsSold: number;
  quantity: number;
  windowDays: number;
}): VelocityEstimate => {
  const days = Math.min(
    VELOCITY_WINDOW_DAYS,
    Math.max(1, Math.floor(windowDays)),
  );
  const sold = Math.max(0, unitsSold);

  if (sold === 0) {
    return {
      windowDays: days,
      unitsSold: 0,
      perDay: 0,
      daysOfStockLeft: null,
      basis: "no_sales",
    };
  }

  if (days < MIN_VELOCITY_WINDOW_DAYS || sold < MIN_VELOCITY_UNITS) {
    return {
      windowDays: days,
      unitsSold: sold,
      perDay: 0,
      daysOfStockLeft: null,
      basis: "too_few_sales",
    };
  }

  const perDay = sold / days;
  return {
    windowDays: days,
    unitsSold: sold,
    perDay,
    // Rounded down: telling a trader "4 days" when it is really 4.9 is worse
    // than telling them "3" and having them reorder a day early.
    daysOfStockLeft: quantity <= 0 ? 0 : Math.floor(quantity / perDay),
    basis: "velocity",
  };
};

/**
 * Whether a location needs a low-stock alert. A location is at risk when it is
 * empty, when it sits at or under its threshold, or when the current sales rate
 * will exhaust it before a restock arrives.
 */
export const isStockAtRisk = ({
  quantity,
  threshold,
  leadTimeDays,
  estimate,
}: {
  quantity: number;
  threshold: number;
  leadTimeDays: number;
  estimate: VelocityEstimate;
}): boolean => {
  if (quantity <= 0) return true;
  if (quantity <= threshold) return true;
  return (
    estimate.daysOfStockLeft !== null &&
    estimate.daysOfStockLeft <= leadTimeDays
  );
};

/** One-line reason used in emails and on the product page. */
export const describeRunOut = (
  estimate: VelocityEstimate,
  sellingUnit: string,
): string => {
  if (estimate.basis === "velocity" && estimate.daysOfStockLeft !== null) {
    if (estimate.daysOfStockLeft === 0) {
      return `out of stock at about ${formatRate(estimate.perDay)} ${sellingUnit} per day`;
    }
    return `about ${estimate.daysOfStockLeft} day${
      estimate.daysOfStockLeft === 1 ? "" : "s"
    } left at ${formatRate(estimate.perDay)} ${sellingUnit} per day`;
  }
  if (estimate.basis === "too_few_sales") {
    return "not enough sales yet to estimate how long it will last";
  }
  return "no sales in the last 30 days";
};

const formatRate = (perDay: number): string =>
  perDay < 1 ? perDay.toFixed(2) : perDay.toFixed(1);

export type RebalanceLocation = {
  storeId: string;
  quantity: number;
  threshold: number;
  leadTimeDays: number;
  estimate: VelocityEstimate;
};

export type RebalanceMove = {
  from: RebalanceLocation;
  to: RebalanceLocation;
  quantity: number;
  needed: number;
};

/**
 * Pairs locations that will run out inside their lead time with locations
 * holding spare stock of the same product. Suggestions for one source never
 * promise the same units twice.
 */
export const planRebalance = (
  locations: RebalanceLocation[],
): RebalanceMove[] => {
  const needy = locations
    .filter(
      (entry) =>
        entry.estimate.perDay > 0 &&
        entry.estimate.daysOfStockLeft !== null &&
        entry.estimate.daysOfStockLeft <= entry.leadTimeDays,
    )
    .sort(
      (a, b) =>
        (a.estimate.daysOfStockLeft ?? 0) -
          (b.estimate.daysOfStockLeft ?? 0) ||
        a.storeId.localeCompare(b.storeId),
    );

  const committed = new Map<string, number>();
  const moves: RebalanceMove[] = [];
  for (const destination of needy) {
    const needed = Math.max(
      1,
      Math.ceil(destination.estimate.perDay * destination.leadTimeDays) -
        destination.quantity,
    );
    const source = locations
      .filter(
        (entry) =>
          entry.storeId !== destination.storeId &&
          entry.quantity > entry.threshold &&
          (entry.estimate.daysOfStockLeft === null ||
            entry.estimate.daysOfStockLeft > entry.leadTimeDays),
      )
      .sort(
        (a, b) =>
          (b.estimate.daysOfStockLeft ?? Number.POSITIVE_INFINITY) -
            (a.estimate.daysOfStockLeft ?? Number.POSITIVE_INFINITY) ||
          a.storeId.localeCompare(b.storeId),
      )[0];
    if (!source) continue;

    const surplus =
      source.quantity - source.threshold - (committed.get(source.storeId) ?? 0);
    const quantity = Math.min(needed, surplus);
    if (quantity < 1) continue;
    committed.set(source.storeId, (committed.get(source.storeId) ?? 0) + quantity);
    moves.push({ from: source, to: destination, quantity, needed });
  }
  return moves;
};
