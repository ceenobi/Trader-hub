/**
 * Pure KYC threshold and identity-matching rules. Kept free of Mongoose and
 * network code so the money gate and Prembly response mapping can be tested
 * directly.
 */

export const KYC_TIER_1_THRESHOLD_KOBO = 2_500_000_000; // ₦25m
export const KYC_TIER_1_WARNING_KOBO = 2_000_000_000; // 80% of ₦25m
/** Tier 2 is deferred; the amount is recorded so the gate has an explicit cap. */
export const KYC_TIER_2_THRESHOLD_KOBO = 7_500_000_000; // ₦75m

export const VERIFICATION_ID_TYPES = ["BVN", "NIN"] as const;
export type VerificationIdType = (typeof VERIFICATION_ID_TYPES)[number];

export const VERIFICATION_STATUSES = [
  "pending",
  "verified",
  "rejected",
  "manual_review",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const VERIFICATION_FAILURE_REASONS = [
  "no_record",
  "details_mismatch",
  "unknown_date_of_birth",
  "id_restricted",
  "duplicate_check",
] as const;
export type VerificationFailureReason =
  (typeof VERIFICATION_FAILURE_REASONS)[number];

export const KYC_MAX_FAILED_ATTEMPTS = 3;
export const KYC_ATTEMPT_WINDOW_MS = 24 * 60 * 60 * 1000;

type CollectionsState = {
  onlineCollectionsKobo?: number | null;
  verificationTier?: number | null;
};

/**
 * The online-collection cap for a verification tier. v1 only enforces the
 * unverified Tier 0 cap; once a trader is Tier 1 verified, Tier 2 is deferred
 * and no further cap is applied yet.
 */
export const verificationCapKobo = (tier: number | null | undefined): number | null =>
  (tier ?? 0) >= 1 ? null : KYC_TIER_1_THRESHOLD_KOBO;

export const isOnlineCollectionsCapped = (
  tenant: CollectionsState,
  amountKobo: number,
): boolean => {
  const cap = verificationCapKobo(tenant.verificationTier);
  if (cap === null) return false;
  const collected = Math.max(0, tenant.onlineCollectionsKobo ?? 0);
  if (collected >= cap) return true;
  return collected + Math.max(0, amountKobo) > cap;
};

export const shouldWarnOnlineCollections = (
  tenant: CollectionsState,
): boolean =>
  (tenant.verificationTier ?? 0) < 1 &&
  (tenant.onlineCollectionsKobo ?? 0) >= KYC_TIER_1_WARNING_KOBO;

export const maskIdLast4 = (idNumber: string): string =>
  idNumber.replace(/\D/g, "").slice(-4);

const normalizeNameText = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/['’`]/g, "")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

export const nameParts = (value: string): string[] =>
  normalizeNameText(value).split(/\s+/).filter(Boolean);

/**
 * Every name part the trader typed must appear somewhere in the provider's
 * recorded names, in any order. Extra recorded names (a middle name the trader
 * did not type) are fine; a missing typed part is a mismatch.
 */
export const namesMatch = (
  submittedName: string,
  recordedNames: Array<string | null | undefined>,
): boolean => {
  const typed = new Set(nameParts(submittedName));
  if (typed.size === 0) return false;
  const recorded = new Set(
    recordedNames
      .filter((name): name is string => typeof name === "string")
      .flatMap(nameParts),
  );
  if (recorded.size === 0) return false;
  return [...typed].every((part) => recorded.has(part));
};

const pad2 = (value: number): string => String(value).padStart(2, "0");

const validIsoDate = (year: number, month: number, day: number): string | null => {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
};

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/**
 * Normalizes the date formats providers return (`11-May-2004`, `11-05-2004`,
 * `2004-05-11`) to a day-precise `YYYY-MM-DD`. Day-first is used for numeric
 * non-ISO dates, matching Nigerian BVN/NIN records.
 */
export const normalizeDateOfBirth = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (iso) {
    return validIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  const dayMonthName = /^(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s/-]+(\d{4})$/.exec(
    text,
  );
  if (dayMonthName) {
    const month = MONTH_NAMES[dayMonthName[2].toLowerCase()];
    if (!month) return null;
    return validIsoDate(Number(dayMonthName[3]), month, Number(dayMonthName[1]));
  }

  const dayFirst = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (dayFirst) {
    return validIsoDate(Number(dayFirst[3]), Number(dayFirst[2]), Number(dayFirst[1]));
  }

  return null;
};

export type DateOfBirthComparison = "match" | "mismatch" | "unknown";

export const compareDateOfBirth = (
  submittedIsoDate: string,
  providerDate: unknown,
): DateOfBirthComparison => {
  const submitted = normalizeDateOfBirth(submittedIsoDate);
  if (!submitted) return "unknown";
  const provider = normalizeDateOfBirth(providerDate);
  if (!provider) return "unknown";
  return submitted === provider ? "match" : "mismatch";
};
