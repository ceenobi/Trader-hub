import type {
  AdminVerificationReviewAction,
  AdminVerificationStatus,
  AdminVerificationStatusFilter,
  VerificationFailureReason,
  VerificationIdType,
  VerificationStatus,
  VerificationSubmission,
} from "@/types";

export const VERIFICATION_ID_TYPES: readonly VerificationIdType[] = [
  "BVN",
  "NIN",
];

export const ADMIN_VERIFICATION_STATUSES: readonly AdminVerificationStatus[] = [
  "manual_review",
  "pending",
  "verified",
  "rejected",
];

export const ADMIN_VERIFICATION_STATUS_FILTERS: readonly AdminVerificationStatusFilter[] =
  [...ADMIN_VERIFICATION_STATUSES, "all"];

export const VERIFICATION_FAILURE_MESSAGES: Record<
  VerificationFailureReason,
  string
> = {
  no_record:
    "We could not find a record for that number. Check the digits and try again.",
  details_mismatch:
    "The name or date of birth you entered does not match the record for that ID. Check your details and try again.",
  unknown_date_of_birth:
    "The record did not include a date of birth we could compare, so our team will review it.",
  id_restricted:
    "The ID provider has restricted this ID, so our team will review it.",
  duplicate_check:
    "This ID was checked very recently, so our team will review it.",
};

export const VERIFICATION_FAILURE_REASON_LABELS: Record<
  VerificationFailureReason,
  string
> = {
  no_record: "No record found",
  details_mismatch: "Details do not match",
  unknown_date_of_birth: "Date of birth missing",
  id_restricted: "ID restricted",
  duplicate_check: "Duplicate check",
};

export const VERIFICATION_STATUS_LABELS: Record<VerificationStatus, string> = {
  pending: "Checking",
  verified: "Verified",
  rejected: "Not verified",
  manual_review: "Under review",
};

export const ADMIN_VERIFICATION_FILTER_LABELS: Record<
  AdminVerificationStatusFilter,
  string
> = {
  manual_review: "Needs review",
  pending: "Checking",
  verified: "Verified",
  rejected: "Rejected",
  all: "All",
};

export const VERIFICATION_ID_LABELS: Record<VerificationIdType, string> = {
  BVN: "BVN",
  NIN: "NIN",
};

export const ID_TYPE_OPTIONS = VERIFICATION_ID_TYPES.map((idType) => ({
  name: VERIFICATION_ID_LABELS[idType],
  id: idType,
}));

/** True while a submission is still occupying the business's active slot. */
export const isVerificationActiveStatus = (
  status: VerificationStatus | null | undefined,
): boolean => status === "pending" || status === "manual_review";

/** Clamped 0-100 progress toward the Tier 1 online-collections cap. */
export const verificationProgressPercent = (
  collectedKobo: number,
  thresholdKobo: number,
): number => {
  if (
    !Number.isFinite(collectedKobo) ||
    !Number.isFinite(thresholdKobo) ||
    thresholdKobo <= 0
  ) {
    return 0;
  }
  return Math.min(
    100,
    Math.max(0, Math.round((collectedKobo / thresholdKobo) * 100)),
  );
};

/**
 * Copy shown to the owner for a rejected submission. An admin review reason
 * takes priority over the provider's failure reason.
 */
export const verificationRejectionDetail = (
  submission: Pick<VerificationSubmission, "failureReason" | "reviewReason">,
): string => {
  if (submission.reviewReason) return submission.reviewReason;
  if (submission.failureReason) {
    return VERIFICATION_FAILURE_MESSAGES[submission.failureReason];
  }
  return "The verification check did not succeed.";
};

/** Why a submission is with the review team, when the provider gave a reason. */
export const verificationReviewDetail = (
  submission: Pick<VerificationSubmission, "failureReason">,
): string =>
  submission.failureReason
    ? VERIFICATION_FAILURE_MESSAGES[submission.failureReason]
    : "Our team will review this submission.";

export type AdminVerificationReviewConfig = {
  action: AdminVerificationReviewAction;
  confirmation: string;
  reasonRequired: boolean;
  dialogTitle: string;
  consequences: string;
  reasonHint: string;
  submitLabel: string;
  pendingLabel: string;
  fallbackError: string;
};

export const ADMIN_VERIFICATION_REVIEW_CONFIG: Record<
  AdminVerificationReviewAction,
  AdminVerificationReviewConfig
> = {
  approve: {
    action: "approve",
    confirmation: "APPROVE",
    reasonRequired: false,
    dialogTitle: "Approve Tier 1 verification?",
    consequences:
      "Marks the business as Tier 1 verified, lifts the online-collections cap for new checkouts, notifies and emails the owner, and records the decision in the admin audit trail.",
    reasonHint:
      "Optional internal note; visible to staff in the verification record. Do not include ID numbers or personal data.",
    submitLabel: "Approve verification",
    pendingLabel: "Approving…",
    fallbackError: "Could not approve this verification.",
  },
  reject: {
    action: "reject",
    confirmation: "REJECT",
    reasonRequired: true,
    dialogTitle: "Reject verification?",
    consequences:
      "Leaves the business unverified, releases the review slot so the owner can try again, sends the owner your reason by email, and records the decision in the admin audit trail.",
    reasonHint:
      "Required. Shown to the business owner. Do not include ID numbers or personal data.",
    submitLabel: "Reject verification",
    pendingLabel: "Rejecting…",
    fallbackError: "Could not reject this verification.",
  },
};

/** Trims a supplied reason and omits a blank value for optional approvals. */
export const buildAdminVerificationReviewRequest = (
  action: AdminVerificationReviewAction,
  values: { reason?: string; confirmation: string },
): { reason?: string; confirmation: string } => {
  const { reasonRequired } = ADMIN_VERIFICATION_REVIEW_CONFIG[action];
  const reason = (values.reason ?? "").trim();
  const omitOptionalReason = !reasonRequired && reason === "";
  return {
    confirmation: values.confirmation,
    ...(omitOptionalReason ? {} : { reason }),
  };
};
