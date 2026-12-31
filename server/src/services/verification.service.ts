import { Types } from "mongoose";
import logger from "../config/logger.js";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";
import verificationSubmissionModel, {
  type IVerificationSubmission,
} from "../models/verification-submission.model.js";
import {
  KYC_ATTEMPT_WINDOW_MS,
  KYC_MAX_FAILED_ATTEMPTS,
  KYC_TIER_1_THRESHOLD_KOBO,
  KYC_TIER_1_WARNING_KOBO,
  isOnlineCollectionsCapped,
  maskIdLast4,
  type VerificationFailureReason,
  type VerificationIdType,
  type VerificationStatus as VerificationStatusValue,
} from "../libs/kyc.js";
import { formatNairaFromKobo } from "../libs/payment-metrics.js";
import { EmailService } from "./email.service.js";
import { createNotification } from "./notification-feed.service.js";
import { recordAudit } from "./audit.service.js";
import { premblyProvider, type PremblyProvider } from "./prembly.provider.js";

type ServiceError = { success: false; status: number; message: string };

export const VERIFICATION_HREF = "/dashboard/settings/verification";
export const PROVIDER_UNAVAILABLE_MESSAGE =
  "Identity verification is temporarily unavailable. Please try again later.";
export const VERIFICATION_ALREADY_DONE_MESSAGE =
  "This business is already verified.";
export const VERIFICATION_IN_PROGRESS_MESSAGE =
  "Your verification is already in progress or under review.";
export const VERIFICATION_ATTEMPT_LIMIT_MESSAGE =
  "Too many failed attempts. Try again in 24 hours.";

const FAILURE_DETAIL: Record<VerificationFailureReason, string> = {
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

export const failureReasonDetail = (
  reason: VerificationFailureReason | undefined,
): string =>
  reason ? FAILURE_DETAIL[reason] : "The verification check did not succeed.";

export type VerificationSubmissionView = {
  id: string;
  idType: VerificationIdType;
  idLast4: string;
  status: VerificationStatusValue;
  failureReason?: VerificationFailureReason;
  reviewReason?: string;
  submittedAt: Date;
  failedAt?: Date;
  reviewedAt?: Date;
};

export type VerificationState = {
  verificationTier: 0 | 1;
  onlineCollectionsKobo: number;
  tier1ThresholdKobo: number;
  warningThresholdKobo: number;
  onlineCollectionsCapped: boolean;
  attemptsUsed: number;
  attemptsRemaining: number;
  submission: VerificationSubmissionView | null;
};

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

const toSubmissionView = (
  submission:
    | Pick<
        IVerificationSubmission,
        | "_id"
        | "idType"
        | "idLast4"
        | "status"
        | "failureReason"
        | "reviewReason"
        | "submittedAt"
        | "failedAt"
        | "reviewedAt"
      >
    | null,
): VerificationSubmissionView | null => {
  if (!submission) return null;
  return {
    id: submission._id.toString(),
    idType: submission.idType,
    idLast4: submission.idLast4,
    status: submission.status,
    ...(submission.failureReason && {
      failureReason: submission.failureReason,
    }),
    ...(submission.reviewReason && { reviewReason: submission.reviewReason }),
    submittedAt: submission.submittedAt,
    ...(submission.failedAt && { failedAt: submission.failedAt }),
    ...(submission.reviewedAt && { reviewedAt: submission.reviewedAt }),
  };
};

/**
 * A provider call is synchronous and bounded to about three minutes, so a
 * `pending` row older than this was orphaned by a crash or restart. Clearing
 * it releases the unique active slot instead of blocking resubmission forever.
 */
const STALE_PENDING_MS = 10 * 60 * 1000;

const releaseStalePendingSubmissions = async (
  tenantId: Types.ObjectId,
  now: Date,
): Promise<void> => {
  await verificationSubmissionModel.deleteMany({
    tenantId,
    status: "pending",
    active: true,
    submittedAt: { $lt: new Date(now.getTime() - STALE_PENDING_MS) },
  });
};

const failedAttemptsInWindow = async (
  tenantId: Types.ObjectId,
  now: Date,
): Promise<number> =>
  verificationSubmissionModel.countDocuments({
    tenantId,
    status: "rejected",
    failedAt: { $gte: new Date(now.getTime() - KYC_ATTEMPT_WINDOW_MS) },
  });

const loadVerificationState = async (
  tenant: {
    _id: Types.ObjectId;
    onlineCollectionsKobo?: number | null;
    verificationTier?: number | null;
  },
  now = new Date(),
): Promise<VerificationState> => {
  const [latest, failed] = await Promise.all([
    verificationSubmissionModel
      .findOne({ tenantId: tenant._id })
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
    failedAttemptsInWindow(tenant._id, now),
  ]);
  const tier = (tenant.verificationTier ?? 0) >= 1 ? 1 : 0;
  const collected = Math.max(0, tenant.onlineCollectionsKobo ?? 0);
  return {
    verificationTier: tier,
    onlineCollectionsKobo: collected,
    tier1ThresholdKobo: KYC_TIER_1_THRESHOLD_KOBO,
    warningThresholdKobo: KYC_TIER_1_WARNING_KOBO,
    onlineCollectionsCapped: tier < 1 && collected >= KYC_TIER_1_THRESHOLD_KOBO,
    attemptsUsed: failed,
    attemptsRemaining: Math.max(0, KYC_MAX_FAILED_ATTEMPTS - failed),
    submission: toSubmissionView(latest as IVerificationSubmission | null),
  };
};

const ownerEmail = async (
  ownerId: Types.ObjectId | string | undefined | null,
): Promise<string | undefined> => {
  if (!ownerId) return undefined;
  const owner = await authUserModel
    .findById(ownerId)
    .select("email")
    .lean();
  return owner?.email;
};

/**
 * Best-effort side effects after a verification state change: in-app
 * notification for the owner, an email, and never blocking the decision.
 */
export const announceOutcome = async ({
  tenantId,
  ownerId,
  idType,
  idLast4,
  type,
  title,
  message,
  emailOutcome,
  detail,
  dedupeKey,
}: {
  tenantId: string;
  ownerId?: Types.ObjectId | string | null;
  idType: string;
  idLast4: string;
  type:
    | "verification_approved"
    | "verification_rejected"
    | "verification_in_review";
  title: string;
  message: string;
  emailOutcome: "approved" | "rejected" | "in_review";
  detail?: string;
  dedupeKey: string;
}): Promise<void> => {
  await createNotification({
    tenantId,
    type,
    title,
    message,
    href: VERIFICATION_HREF,
    audience: "owner",
    dedupeKey,
  });

  const email = await ownerEmail(ownerId);
  if (!email) return;
  try {
    await EmailService.sendVerificationOutcomeEmail({
      to: email,
      outcome: emailOutcome,
      idType,
      idLast4,
      ...(detail && { detail }),
      tenantId,
    });
  } catch (error) {
    logger.warn(
      { err: error, tenantId, type },
      "Verification email could not be queued",
    );
  }
};

export const getVerificationStatusService = async (
  tenantId: string,
): Promise<{ success: true; verification: VerificationState } | ServiceError> => {
  if (!Types.ObjectId.isValid(tenantId)) {
    return { success: false, status: 404, message: "Business not found." };
  }
  const tenant = await tenantModel
    .findById(tenantId)
    .select("onlineCollectionsKobo verificationTier")
    .lean();
  if (!tenant) {
    return { success: false, status: 404, message: "Business not found." };
  }
  const now = new Date();
  await releaseStalePendingSubmissions(tenant._id, now);
  return {
    success: true,
    verification: await loadVerificationState(tenant, now),
  };
};

/**
 * Owner submits a BVN or NIN for Tier 1 verification. The raw number only
 * travels to Prembly in the request body; we persist the masked last 4 digits,
 * the decision, and the provider reference. Provider/config problems never
 * consume an attempt and never reject the trader.
 */
export const submitVerificationService = async ({
  tenantId,
  ownerId,
  input,
  actor = {},
  provider = premblyProvider,
}: {
  tenantId: string;
  ownerId: string;
  input: {
    idType: VerificationIdType;
    idNumber: string;
    fullName: string;
    dateOfBirth: string;
  };
  actor?: { ip?: string; userAgent?: string };
  provider?: PremblyProvider;
}): Promise<
  | { success: true; verification: VerificationState; message: string }
  | ServiceError
> => {
  if (!Types.ObjectId.isValid(tenantId)) {
    return { success: false, status: 404, message: "Business not found." };
  }
  const tenant = await tenantModel
    .findById(tenantId)
    .select("name owner onlineCollectionsKobo verificationTier")
    .lean();
  if (!tenant) {
    return { success: false, status: 404, message: "Business not found." };
  }
  if ((tenant.verificationTier ?? 0) >= 1) {
    return {
      success: false,
      status: 409,
      message: VERIFICATION_ALREADY_DONE_MESSAGE,
    };
  }
  if (!provider.isConfigured()) {
    return {
      success: false,
      status: 503,
      message: PROVIDER_UNAVAILABLE_MESSAGE,
    };
  }

  const now = new Date();
  await releaseStalePendingSubmissions(tenant._id, now);
  const failed = await failedAttemptsInWindow(tenant._id, now);
  if (failed >= KYC_MAX_FAILED_ATTEMPTS) {
    return {
      success: false,
      status: 429,
      message: VERIFICATION_ATTEMPT_LIMIT_MESSAGE,
    };
  }

  const existingActive = await verificationSubmissionModel
    .findOne({ tenantId: tenant._id, active: true })
    .select("status")
    .lean();
  if (existingActive) {
    return {
      success: false,
      status: 409,
      message: VERIFICATION_IN_PROGRESS_MESSAGE,
    };
  }

  const idLast4 = maskIdLast4(input.idNumber);
  let submission: IVerificationSubmission;
  try {
    submission = await verificationSubmissionModel.create({
      tenantId: tenant._id,
      ownerId: new Types.ObjectId(ownerId),
      idType: input.idType,
      idLast4,
      status: "pending",
      active: true,
      provider: "prembly",
      submittedAt: now,
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return {
        success: false,
        status: 409,
        message: VERIFICATION_IN_PROGRESS_MESSAGE,
      };
    }
    throw error;
  }

  let outcome;
  try {
    outcome = await provider.verify({
      idType: input.idType,
      idNumber: input.idNumber,
      submittedName: input.fullName,
      submittedDateOfBirth: input.dateOfBirth,
    });
  } catch (error) {
    logger.warn(
      { err: error, tenantId, idType: input.idType },
      "Verification provider call failed",
    );
    await verificationSubmissionModel
      .deleteOne({ _id: submission._id, status: "pending" })
      .catch(() => undefined);
    return {
      success: false,
      status: 503,
      message: PROVIDER_UNAVAILABLE_MESSAGE,
    };
  }

  if (outcome.kind === "transient" || outcome.kind === "provider_error") {
    logger.warn(
      {
        tenantId,
        idType: input.idType,
        outcome: outcome.kind,
        code: outcome.code,
      },
      "Verification provider unavailable",
    );
    await verificationSubmissionModel
      .deleteOne({ _id: submission._id, status: "pending" })
      .catch(() => undefined);
    return {
      success: false,
      status: 503,
      message: PROVIDER_UNAVAILABLE_MESSAGE,
    };
  }

  const auditBase = {
    tenantId,
    actorId: ownerId,
    actorRole: "owner" as const,
    targetType: "verification",
    targetId: submission._id.toString(),
    ...(actor.ip && { ip: actor.ip }),
    ...(actor.userAgent && { userAgent: actor.userAgent }),
  };

  if (outcome.kind === "verified") {
    const verifiedUpdate = await verificationSubmissionModel.updateOne(
      { _id: submission._id, status: "pending" },
      {
        $set: {
          status: "verified",
          active: false,
          ...(outcome.referenceId && {
            providerReference: outcome.referenceId,
          }),
        },
      },
    );
    // The pending row could have been resolved or cleared meanwhile; never
    // promote the tenant without claiming its own submission row first.
    if (verifiedUpdate.matchedCount === 0) {
      return {
        success: false,
        status: 409,
        message: "This verification request is no longer pending.",
      };
    }
    await tenantModel.updateOne(
      { _id: tenant._id },
      { $set: { verificationTier: 1 } },
    );
    await recordAudit({
      ...auditBase,
      action: "verification_submitted",
      summary: `Submitted ${input.idType} ending ${idLast4} for ${tenant.name} verification`,
    });
    await recordAudit({
      ...auditBase,
      action: "verification_approved",
      summary: `Verified ${tenant.name} with ${input.idType} ending ${idLast4}`,
      metadata: {
        idType: input.idType,
        idLast4,
        ...(outcome.referenceId && { providerReference: outcome.referenceId }),
      },
    });
    await announceOutcome({
      tenantId,
      ownerId: tenant.owner,
      idType: input.idType,
      idLast4,
      type: "verification_approved",
      title: "Your business is verified",
      message: `Tier 1 verification complete for ${input.idType} ending ${idLast4}.`,
      emailOutcome: "approved",
      dedupeKey: `verification_approved:${submission._id.toString()}`,
    });
    return {
      success: true,
      verification: await loadVerificationState({
        ...tenant,
        verificationTier: 1,
      }),
      message: "Business verified.",
    };
  }

  if (outcome.kind === "rejected") {
    const failedAt = new Date();
    await verificationSubmissionModel.updateOne(
      { _id: submission._id, status: "pending" },
      {
        $set: {
          status: "rejected",
          active: false,
          failureReason: outcome.reason,
          failedAt,
          ...(outcome.referenceId && {
            providerReference: outcome.referenceId,
          }),
        },
      },
    );
    await recordAudit({
      ...auditBase,
      action: "verification_submitted",
      summary: `Submitted ${input.idType} ending ${idLast4} for ${tenant.name} verification`,
    });
    await recordAudit({
      ...auditBase,
      action: "verification_rejected",
      summary: `Verification check failed for ${tenant.name} (${outcome.reason})`,
      metadata: {
        idType: input.idType,
        idLast4,
        failureReason: outcome.reason,
        ...(outcome.referenceId && { providerReference: outcome.referenceId }),
      },
    });
    const detail = failureReasonDetail(outcome.reason);
    await announceOutcome({
      tenantId,
      ownerId: tenant.owner,
      idType: input.idType,
      idLast4,
      type: "verification_rejected",
      title: "We couldn’t confirm your identity",
      message: detail,
      emailOutcome: "rejected",
      detail,
      dedupeKey: `verification_rejected:${submission._id.toString()}`,
    });
    return {
      success: true,
      verification: await loadVerificationState(tenant),
      message: "Verification could not be confirmed.",
    };
  }

  // manual_review: keep the submission active so no second one is accepted
  // until a staff member decides.
  await verificationSubmissionModel.updateOne(
    { _id: submission._id, status: "pending" },
    {
      $set: {
        status: "manual_review",
        failureReason: outcome.reason,
        ...(outcome.referenceId && {
          providerReference: outcome.referenceId,
        }),
      },
    },
  );
  await recordAudit({
    ...auditBase,
    action: "verification_submitted",
    summary: `Sent ${tenant.name} verification for manual review (${outcome.reason})`,
    metadata: {
      idType: input.idType,
      idLast4,
      failureReason: outcome.reason,
      ...(outcome.referenceId && { providerReference: outcome.referenceId }),
    },
  });
  const detail = failureReasonDetail(outcome.reason);
  await announceOutcome({
    tenantId,
    ownerId: tenant.owner,
    idType: input.idType,
    idLast4,
    type: "verification_in_review",
    title: "Your verification is being reviewed",
    message: detail,
    emailOutcome: "in_review",
    detail,
    dedupeKey: `verification_in_review:${submission._id.toString()}`,
  });
  return {
    success: true,
    verification: await loadVerificationState(tenant),
    message: "Verification sent for review.",
  };
};

/**
 * Claim the one-time 80% warning after a successful online collection. The
 * atomic marker ensures overlapping webhooks send it at most once; it is only
 * sent to unverified businesses. Never throws into the payment path.
 */
export const maybeSendCollectionThresholdWarning = async (
  tenantId: string,
): Promise<void> => {
  if (!Types.ObjectId.isValid(tenantId)) return;
  try {
    const tenant = await tenantModel
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(tenantId),
          // Legacy tenants created before KYC existed have no verificationTier
          // field; the schema default only applies to new documents.
          verificationTier: { $ne: 1 },
          onlineCollectionsKobo: { $gte: KYC_TIER_1_WARNING_KOBO },
          onlineCollectionsWarningSentAt: { $exists: false },
        },
        { $set: { onlineCollectionsWarningSentAt: new Date() } },
        { returnDocument: "after" },
      )
      .select("name owner onlineCollectionsKobo")
      .lean();
    if (!tenant) return;

    const collected = Math.max(0, tenant.onlineCollectionsKobo ?? 0);
    const capped = collected >= KYC_TIER_1_THRESHOLD_KOBO;
    const title = capped
      ? "Online checkout is paused until you verify"
      : "You’re close to the online payments limit";
    const message = capped
      ? `You have collected ${formatNairaFromKobo(collected)} online. Verify your business to switch online checkout back on.`
      : `You have collected ${formatNairaFromKobo(collected)} online. Verify your business before ${formatNairaFromKobo(KYC_TIER_1_THRESHOLD_KOBO)} to keep online checkout open.`;

    await createNotification({
      tenantId,
      type: "verification_warning",
      title,
      message,
      href: VERIFICATION_HREF,
      audience: "owner",
      dedupeKey: `verification_warning:${tenantId}`,
    });
    await recordAudit({
      tenantId,
      actorRole: "system",
      action: "verification_warning_sent",
      targetType: "tenant",
      targetId: tenantId,
      summary: capped
        ? `Online payments cap reached for ${tenant.name}; verification needed`
        : `80% online collections warning sent to ${tenant.name}`,
      metadata: { onlineCollectionsKobo: collected, capped },
    });

    const email = await ownerEmail(tenant.owner);
    if (!email) return;
    try {
      await EmailService.sendVerificationWarningEmail({
        to: email,
        businessName: tenant.name,
        collectedKobo: collected,
        thresholdKobo: KYC_TIER_1_THRESHOLD_KOBO,
        capped,
        tenantId,
      });
    } catch (error) {
      logger.warn(
        { err: error, tenantId },
        "Verification warning email could not be queued",
      );
    }
  } catch (error) {
    logger.warn(
      { err: error, tenantId },
      "Verification threshold warning failed",
    );
  }
};

/** Admin data helper: mask/cap state for a tenant document. */
export const tenantVerificationSummary = (tenant: {
  onlineCollectionsKobo?: number | null;
  verificationTier?: number | null;
}) => ({
  tier: (tenant.verificationTier ?? 0) >= 1 ? 1 : 0,
  onlineCollectionsKobo: Math.max(0, tenant.onlineCollectionsKobo ?? 0),
  tier1ThresholdKobo: KYC_TIER_1_THRESHOLD_KOBO,
  warningThresholdKobo: KYC_TIER_1_WARNING_KOBO,
  capped:
    (tenant.verificationTier ?? 0) < 1 &&
    isOnlineCollectionsCapped(tenant, 0),
});
