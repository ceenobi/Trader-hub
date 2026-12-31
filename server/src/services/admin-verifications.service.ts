import { Types } from "mongoose";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";
import verificationSubmissionModel from "../models/verification-submission.model.js";
import type { AuditActorRole } from "../types/audit.js";
import { recordAudit } from "./audit.service.js";
import { announceOutcome } from "./verification.service.js";

type ServiceError = { success: false; status: number; message: string };

export type VerificationReviewActor = {
  actorId: string | null;
  actorRole: AuditActorRole;
  ip?: string;
  userAgent?: string;
};

type VerificationListStatus =
  | "manual_review"
  | "pending"
  | "verified"
  | "rejected"
  | "all";

const REVIEW_REASON_MESSAGE = "Enter a reason of up to 300 characters.";

const normalizeReason = (reason: string | undefined): string | null => {
  if (reason === undefined) return "";
  const trimmed = reason.trim();
  if (trimmed.length > 300) return null;
  return trimmed;
};

const reviewerRoleFor = (
  actor: VerificationReviewActor,
): "admin" | "super_admin" | null =>
  actor.actorRole === "admin" || actor.actorRole === "super_admin"
    ? actor.actorRole
    : null;

export const listAdminVerificationsService = async ({
  status,
  page,
  limit,
}: {
  status: VerificationListStatus;
  page: number;
  limit: number;
}) => {
  const filter = status === "all" ? {} : { status };
  const [rows, total] = await Promise.all([
    verificationSubmissionModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select(
        "tenantId idType idLast4 status failureReason provider providerReference submittedAt failedAt reviewedAt reviewerRole reviewReason createdAt updatedAt",
      )
      .lean(),
    verificationSubmissionModel.countDocuments(filter),
  ]);

  const tenantIds = [
    ...new Set(rows.map((row) => row.tenantId.toString())),
  ].map((id) => new Types.ObjectId(id));
  const tenants = await tenantModel
    .find({ _id: { $in: tenantIds } })
    .select("name owner")
    .lean();
  const tenantById = new Map(
    tenants.map((tenant) => [tenant._id.toString(), tenant]),
  );
  const ownerIds = tenants
    .map((tenant) => tenant.owner)
    .filter((owner): owner is Types.ObjectId => Boolean(owner));
  const owners = await authUserModel
    .find({ _id: { $in: ownerIds } })
    .select("name email")
    .lean();
  const ownerById = new Map(owners.map((owner) => [owner._id.toString(), owner]));

  return {
    items: rows.map((row) => {
      const tenant = tenantById.get(row.tenantId.toString());
      const owner = tenant?.owner ? ownerById.get(tenant.owner.toString()) : undefined;
      return {
        id: row._id.toString(),
        tenantId: row.tenantId.toString(),
        businessName: tenant?.name ?? "Unknown business",
        ownerName: owner?.name ?? "",
        ownerEmail: owner?.email ?? "",
        idType: row.idType,
        idLast4: row.idLast4,
        status: row.status,
        failureReason: row.failureReason ?? null,
        provider: row.provider,
        providerReference: row.providerReference ?? null,
        submittedAt: row.submittedAt,
        failedAt: row.failedAt ?? null,
        reviewedAt: row.reviewedAt ?? null,
        reviewerRole: row.reviewerRole ?? null,
        reviewReason: row.reviewReason ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    }),
    total,
    page,
    limit,
  };
};

const loadSubmissionForReview = async (submissionId: string) => {
  if (!Types.ObjectId.isValid(submissionId)) {
    return { success: false as const, status: 404, message: "Verification not found." };
  }
  const submission = await verificationSubmissionModel
    .findById(submissionId)
    .select(
      "tenantId idType idLast4 status active providerReference reviewReason",
    )
    .lean();
  if (!submission) {
    return { success: false as const, status: 404, message: "Verification not found." };
  }
  const tenant = await tenantModel
    .findById(submission.tenantId)
    .select("name owner verificationTier")
    .lean();
  if (!tenant) {
    return { success: false as const, status: 404, message: "Business not found." };
  }
  return { success: true as const, submission, tenant };
};

export const approveVerificationService = async ({
  submissionId,
  reason,
  actor,
}: {
  submissionId: string;
  reason?: string;
  actor: VerificationReviewActor;
}): Promise<{ success: true; changed: boolean } | ServiceError> => {
  const reviewerRole = reviewerRoleFor(actor);
  if (!reviewerRole) {
    return { success: false, status: 403, message: "Access denied." };
  }
  const normalizedReason = normalizeReason(reason);
  if (normalizedReason === null) {
    return { success: false, status: 400, message: REVIEW_REASON_MESSAGE };
  }

  const loaded = await loadSubmissionForReview(submissionId);
  if (!loaded.success) return loaded;
  const { submission, tenant } = loaded;

  if (submission.status === "verified") {
    return { success: true, changed: false };
  }
  if (submission.status === "rejected") {
    return {
      success: false,
      status: 409,
      message: "This verification was already rejected.",
    };
  }
  if (submission.status !== "manual_review") {
    return {
      success: false,
      status: 409,
      message: "This verification is not waiting for review.",
    };
  }

  const now = new Date();
  const reviewedBy =
    actor.actorId && Types.ObjectId.isValid(actor.actorId)
      ? new Types.ObjectId(actor.actorId)
      : undefined;
  const claimed = await verificationSubmissionModel.findOneAndUpdate(
    {
      _id: submission._id,
      status: "manual_review",
      active: true,
    },
    {
      $set: {
        status: "verified",
        active: false,
        reviewedAt: now,
        reviewerRole,
        ...(reviewedBy && { reviewedBy }),
        ...(normalizedReason && { reviewReason: normalizedReason }),
      },
    },
    { returnDocument: "after" },
  );
  if (!claimed) {
    const fresh = await verificationSubmissionModel
      .findById(submission._id)
      .select("status")
      .lean();
    if (fresh?.status === "verified") {
      return { success: true, changed: false };
    }
    return {
      success: false,
      status: 409,
      message: "This verification was already decided.",
    };
  }

  await tenantModel.updateOne(
    { _id: tenant._id },
    { $set: { verificationTier: 1 } },
  );
  await recordAudit({
    tenantId: tenant._id.toString(),
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "admin_verification_approved",
    targetType: "verification",
    targetId: submission._id.toString(),
    summary: `Approved Tier 1 verification for ${tenant.name}`,
    metadata: {
      idType: submission.idType,
      idLast4: submission.idLast4,
      ...(normalizedReason && { reason: normalizedReason }),
      ...(submission.providerReference && {
        providerReference: submission.providerReference,
      }),
    },
    ...(actor.ip && { ip: actor.ip }),
    ...(actor.userAgent && { userAgent: actor.userAgent }),
  });
  await announceOutcome({
    tenantId: tenant._id.toString(),
    ownerId: tenant.owner,
    idType: submission.idType,
    idLast4: submission.idLast4,
    type: "verification_approved",
    title: "Your business is verified",
    message: `Tier 1 verification complete for ${submission.idType} ending ${submission.idLast4}.`,
    emailOutcome: "approved",
    dedupeKey: `verification_approved:${submission._id.toString()}`,
  });

  return { success: true, changed: true };
};

export const rejectVerificationService = async ({
  submissionId,
  reason,
  actor,
}: {
  submissionId: string;
  reason: string;
  actor: VerificationReviewActor;
}): Promise<{ success: true; changed: boolean } | ServiceError> => {
  const reviewerRole = reviewerRoleFor(actor);
  if (!reviewerRole) {
    return { success: false, status: 403, message: "Access denied." };
  }
  const trimmed = reason.trim();
  if (!trimmed || trimmed.length > 300) {
    return { success: false, status: 400, message: REVIEW_REASON_MESSAGE };
  }

  const loaded = await loadSubmissionForReview(submissionId);
  if (!loaded.success) return loaded;
  const { submission, tenant } = loaded;

  if (submission.status === "rejected") {
    return { success: true, changed: false };
  }
  if (submission.status === "verified") {
    return {
      success: false,
      status: 409,
      message: "This verification was already approved.",
    };
  }
  if (submission.status !== "manual_review") {
    return {
      success: false,
      status: 409,
      message: "This verification is not waiting for review.",
    };
  }

  const now = new Date();
  const reviewedBy =
    actor.actorId && Types.ObjectId.isValid(actor.actorId)
      ? new Types.ObjectId(actor.actorId)
      : undefined;
  const claimed = await verificationSubmissionModel.findOneAndUpdate(
    {
      _id: submission._id,
      status: "manual_review",
      active: true,
    },
    {
      $set: {
        status: "rejected",
        active: false,
        reviewedAt: now,
        reviewerRole,
        reviewReason: trimmed,
        ...(reviewedBy && { reviewedBy }),
      },
    },
    { returnDocument: "after" },
  );
  if (!claimed) {
    const fresh = await verificationSubmissionModel
      .findById(submission._id)
      .select("status")
      .lean();
    if (fresh?.status === "rejected") {
      return { success: true, changed: false };
    }
    return {
      success: false,
      status: 409,
      message: "This verification was already decided.",
    };
  }

  await recordAudit({
    tenantId: tenant._id.toString(),
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "admin_verification_rejected",
    targetType: "verification",
    targetId: submission._id.toString(),
    summary: `Rejected Tier 1 verification for ${tenant.name}`,
    metadata: {
      idType: submission.idType,
      idLast4: submission.idLast4,
      reason: trimmed,
      ...(submission.providerReference && {
        providerReference: submission.providerReference,
      }),
    },
    ...(actor.ip && { ip: actor.ip }),
    ...(actor.userAgent && { userAgent: actor.userAgent }),
  });
  await announceOutcome({
    tenantId: tenant._id.toString(),
    ownerId: tenant.owner,
    idType: submission.idType,
    idLast4: submission.idLast4,
    type: "verification_rejected",
    title: "We couldn’t confirm your identity",
    message: trimmed,
    emailOutcome: "rejected",
    detail: trimmed,
    dedupeKey: `verification_rejected_review:${submission._id.toString()}`,
  });

  return { success: true, changed: true };
};
