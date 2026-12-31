import {
  compareDateOfBirth,
  namesMatch,
  type VerificationFailureReason,
} from "./kyc.js";

export type PremblyOutcome =
  | { kind: "verified"; referenceId: string | null }
  | {
      kind: "rejected";
      reason: Extract<VerificationFailureReason, "no_record" | "details_mismatch">;
      referenceId: string | null;
    }
  | {
      kind: "manual_review";
      reason: Extract<
        VerificationFailureReason,
        "unknown_date_of_birth" | "id_restricted" | "duplicate_check"
      >;
      referenceId: string | null;
    }
  | { kind: "transient"; code: string; referenceId: string | null }
  | { kind: "provider_error"; code: string; referenceId: string | null };

type UnknownRecord = Record<string, unknown>;

const asRecord = (value: unknown): UnknownRecord | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;

const readString = (value: unknown): string | undefined => {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
};

const firstString = (...values: unknown[]): string | undefined => {
  for (const value of values) {
    const text = readString(value);
    if (text) return text;
  }
  return undefined;
};

export const PREMBLY_KEY_PREFIXES = ["test_sk_", "live_sk_"] as const;

export const isValidPremblySecretKey = (key: string): boolean =>
  PREMBLY_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));

export const readPremblyResponseCode = (
  envelope: UnknownRecord | null,
): string | undefined => {
  if (!envelope) return undefined;
  const code = envelope.response_code ?? envelope.responseCode;
  return readString(code);
};

export const readPremblyReferenceId = (
  envelope: UnknownRecord | null,
): string | null => {
  if (!envelope) return null;
  return (
    firstString(
      envelope.reference_id,
      envelope.referenceId,
      asRecord(envelope.verification)?.reference,
    ) ?? null
  );
};

const readRecordNames = (data: UnknownRecord | null): string[] => {
  if (!data) return [];
  return [
    data.firstName,
    data.firstname,
    data.first_name,
    data.middleName,
    data.middlename,
    data.middle_name,
    data.lastName,
    data.lastname,
    data.last_name,
    data.surname,
  ]
    .map(readString)
    .filter((name): name is string => Boolean(name));
};

const readRecordDateOfBirth = (data: UnknownRecord | null): string | undefined => {
  if (!data) return undefined;
  return firstString(
    data.dateOfBirth,
    data.date_of_birth,
    data.birthdate,
    data.dob,
  );
};

/**
 * Maps a Prembly verification envelope to our own decision. Codes follow the
 * provider contract: 00 record found (we compare details ourselves), 01 no
 * record, 02/10/99 transient, 03/04/05 account/config problems, 07 ID
 * restricted, 08 recent duplicate check.
 */
export const mapPremblyOutcome = ({
  envelope,
  submittedName,
  submittedDateOfBirth,
}: {
  envelope: unknown;
  submittedName: string;
  submittedDateOfBirth: string;
}): PremblyOutcome => {
  const record = asRecord(envelope);
  const referenceId = readPremblyReferenceId(record);
  const code = readPremblyResponseCode(record) ?? "unknown";

  switch (code) {
    case "00": {
      const dataRecord = asRecord(record?.data);
      const recordedNames = readRecordNames(dataRecord);
      // A "record found" envelope with no recognizable name fields is a
      // provider/schema problem, not a trader mismatch. Never consume an
      // attempt for it.
      if (recordedNames.length === 0) {
        return { kind: "provider_error", code: "empty_record", referenceId };
      }
      if (!namesMatch(submittedName, recordedNames)) {
        return { kind: "rejected", reason: "details_mismatch", referenceId };
      }
      const dob = compareDateOfBirth(
        submittedDateOfBirth,
        readRecordDateOfBirth(dataRecord),
      );
      if (dob === "unknown") {
        return { kind: "manual_review", reason: "unknown_date_of_birth", referenceId };
      }
      if (dob === "mismatch") {
        return { kind: "rejected", reason: "details_mismatch", referenceId };
      }
      return { kind: "verified", referenceId };
    }
    case "01":
      return { kind: "rejected", reason: "no_record", referenceId };
    case "02":
    case "10":
    case "99":
      return { kind: "transient", code, referenceId };
    case "03":
    case "04":
    case "05":
      return { kind: "provider_error", code, referenceId };
    case "07":
      return { kind: "manual_review", reason: "id_restricted", referenceId };
    case "08":
      return { kind: "manual_review", reason: "duplicate_check", referenceId };
    default:
      return { kind: "provider_error", code, referenceId };
  }
};
