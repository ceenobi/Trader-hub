/** Ranges the dashboard can summarise. */
export const PAYMENT_RANGES = ["today", "week", "month"] as const;
export type PaymentRange = (typeof PAYMENT_RANGES)[number];

const DAY_MS = 86_400_000;

/**
 * Ownashop currently trades in Nigeria only, and West Africa Time never changes
 * for daylight saving, so a fixed offset is exact. Keep this as the single
 * place to change when a tenant timezone becomes configurable.
 */
export const LAGOS_OFFSET_MS = 3_600_000;

/** IANA-friendly UTC offset for Mongo date operators (`$dateToString`). */
export const LAGOS_TIMEZONE = "+01:00";

const shift = (date: Date): Date => new Date(date.getTime() + LAGOS_OFFSET_MS);

/** Start of the Lagos day, as a UTC instant. */
export const startOfLagosDay = (date: Date): Date => {
  const shifted = date.getTime() + LAGOS_OFFSET_MS;
  return new Date(Math.floor(shifted / DAY_MS) * DAY_MS - LAGOS_OFFSET_MS);
};

/** Start of the Lagos week (Monday), as a UTC instant. */
const startOfLagosWeek = (date: Date): Date => {
  const day = startOfLagosDay(date);
  const daysSinceMonday = (shift(date).getUTCDay() + 6) % 7;
  return new Date(day.getTime() - daysSinceMonday * DAY_MS);
};

/** Start of the Lagos calendar month, as a UTC instant. */
export const startOfLagosMonth = (date: Date): Date => {
  const local = shift(date);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - LAGOS_OFFSET_MS,
  );
};

const startOfPreviousLagosMonth = (date: Date): Date => {
  const local = shift(date);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 1, 1) -
      LAGOS_OFFSET_MS,
  );
};

/** `YYYY-MM-DD` for the Lagos calendar date a timestamp falls on. */
export const lagosDateKey = (date: Date): string =>
  shift(date).toISOString().slice(0, 10);

export type RangeWindow = {
  start: Date;
  end: Date;
  previousStart: Date;
  previousEnd: Date;
};

/**
 * Current window plus the comparable previous one. The previous window keeps
 * the same elapsed length, so "today" compares with yesterday up to the same
 * clock time instead of a full day.
 */
export const getRangeWindow = (
  range: PaymentRange,
  now = new Date(),
): RangeWindow => {
  const start =
    range === "today"
      ? startOfLagosDay(now)
      : range === "week"
        ? startOfLagosWeek(now)
        : startOfLagosMonth(now);

  const previousStart =
    range === "today"
      ? new Date(start.getTime() - DAY_MS)
      : range === "week"
        ? new Date(start.getTime() - 7 * DAY_MS)
        : startOfPreviousLagosMonth(now);

  const elapsed = now.getTime() - start.getTime();
  // A short previous month cannot swallow more than its own length.
  const previousEnd = new Date(
    Math.min(previousStart.getTime() + elapsed, start.getTime()),
  );

  return { start, end: now, previousStart, previousEnd };
};

export type RangeSeriesPoint = {
  key: string;
  label: string;
  amountKobo: number;
};

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOUR_LABELS = [
  "12am",
  "3am",
  "6am",
  "9am",
  "12pm",
  "3pm",
  "6pm",
  "9pm",
];

/**
 * Empty buckets for the current window: eight 3-hour slots for today, the
 * seven Lagos weekdays for a week, and the calendar weeks of the month.
 */
export const getRangeSeries = (
  range: PaymentRange,
  now = new Date(),
): RangeSeriesPoint[] => {
  if (range === "today") {
    return HOUR_LABELS.map((label, index) => ({
      key: String(index),
      label,
      amountKobo: 0,
    }));
  }

  if (range === "week") {
    const weekStart = startOfLagosWeek(now);
    return Array.from({ length: 7 }, (_, index) => {
      const key = lagosDateKey(new Date(weekStart.getTime() + index * DAY_MS));
      const weekday = new Date(`${key}T00:00:00.000Z`).getUTCDay();
      return { key, label: WEEKDAY_LABELS[weekday], amountKobo: 0 };
    });
  }

  const local = shift(now);
  const daysInMonth = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const weekCount = Math.ceil(daysInMonth / 7);

  return Array.from({ length: weekCount }, (_, index) => {
    const from = index * 7 + 1;
    const to = Math.min(daysInMonth, from + 6);
    return { key: `w${index + 1}`, label: `${from}–${to}`, amountKobo: 0 };
  });
};

/**
 * Maps an aggregation bucket onto a series key. The pipeline groups payments by
 * Lagos hour (`%H`) for today and by Lagos date (`%Y-%m-%d`) otherwise.
 */
export const getRangeBucketKey = (
  range: PaymentRange,
  bucket: string,
): string => {
  if (range === "today") return String(Math.floor(Number(bucket) / 3));
  if (range === "week") return bucket;
  return `w${Math.ceil(Number(bucket.slice(8, 10)) / 7)}`;
};

/** Series key for the bucket that contains `now`, used to highlight it. */
export const getRangeCurrentKey = (
  range: PaymentRange,
  now = new Date(),
): string => {
  const local = shift(now);
  if (range === "today") return String(Math.floor(local.getUTCHours() / 3));
  if (range === "week") return lagosDateKey(now);
  return `w${Math.ceil(local.getUTCDate() / 7)}`;
};

/**
 * Naira text for non-UI outputs (PDF receipts). "NGN" instead of ₦ because the
 * built-in PDF fonts do not include the naira glyph.
 */
export const formatNairaFromKobo = (kobo: number): string =>
  `NGN ${(kobo / 100).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
