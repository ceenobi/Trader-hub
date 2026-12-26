import { Types } from "mongoose";
import tenantModel from "../models/tenant.model.js";
import memberModel from "../models/member.model.js";
import { destroyTenantSessions } from "../libs/session.js";
import { recordAudit } from "./audit.service.js";
import type { AuditActorRole } from "../types/audit.js";

export const SUSPENSION_REASON_MESSAGE =
  "Enter a reason of up to 300 characters.";

export type SuspensionActor = {
  actorId: string | null;
  actorRole: AuditActorRole;
  ip?: string;
  userAgent?: string;
};

export type SuspensionResult =
  | { success: true; changed: boolean }
  | { success: false; status: 400 | 404; message: string };

/** Trims a required reason and rejects blank/over-300 values. */
export const normalizeRequiredControlReason = (
  reason: string,
): string | null => {
  const trimmed = reason.trim();
  if (!trimmed || trimmed.length > 300) return null;
  return trimmed;
};

/**
 * Trims an optional reason. Returns `undefined` when omitted, `null` when
 * supplied but invalid (blank or over 300 characters).
 */
export const normalizeOptionalControlReason = (
  reason: string | undefined,
): string | undefined | null => {
  if (reason === undefined) return undefined;
  return normalizeRequiredControlReason(reason);
};

const auditActorFields = (actor: SuspensionActor) => ({
  ...(actor.ip && { ip: actor.ip }),
  ...(actor.userAgent && { userAgent: actor.userAgent }),
});

/**
 * Suspends a business: blocks sign-in, app access and public invoice/statement
 * pages, and revokes every member session. Distinct from
 * `paymentsSuspendedAt` (online-payments pause only), which is never touched.
 */
export const suspendTenantService = async ({
  tenantId,
  reason,
  actor,
}: {
  tenantId: string;
  reason: string;
  actor: SuspensionActor;
}): Promise<SuspensionResult> => {
  const trimmed = normalizeRequiredControlReason(reason);
  if (!trimmed) {
    return {
      success: false,
      status: 400,
      message: SUSPENSION_REASON_MESSAGE,
    };
  }

  if (!Types.ObjectId.isValid(tenantId)) {
    return { success: false, status: 404, message: "Business not found." };
  }
  const tenant = await tenantModel.findById(tenantId);
  if (!tenant) {
    return { success: false, status: 404, message: "Business not found." };
  }
  if (tenant.suspendedAt) {
    return { success: true, changed: false };
  }

  const suspendedBy =
    actor.actorId && Types.ObjectId.isValid(actor.actorId)
      ? new Types.ObjectId(actor.actorId)
      : undefined;
  const claimed = await tenantModel.findOneAndUpdate(
    { _id: tenant._id, suspendedAt: null },
    {
      $set: {
        suspendedAt: new Date(),
        suspendedReason: trimmed,
        ...(suspendedBy && { suspendedBy }),
      },
    },
    { returnDocument: "after" },
  );
  if (!claimed) {
    return { success: true, changed: false };
  }

  const members = await memberModel
    .find({ organizationId: tenant._id })
    .select("userId")
    .lean();
  const userIds = [
    ...new Set([
      tenant.owner.toString(),
      ...members.map((member) => member.userId.toString()),
    ]),
  ];
  await destroyTenantSessions(tenantId, userIds);

  await recordAudit({
    tenantId,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "business_suspended",
    targetType: "tenant",
    targetId: tenantId,
    summary: `Suspended ${tenant.name}`,
    metadata: { reason: trimmed },
    ...auditActorFields(actor),
  });

  return { success: true, changed: true };
};

/** Clears a business suspension without touching online-payments pause state. */
export const restoreTenantService = async ({
  tenantId,
  reason,
  actor,
}: {
  tenantId: string;
  actor: SuspensionActor;
  reason?: string;
}): Promise<SuspensionResult> => {
  const normalizedReason = normalizeOptionalControlReason(reason);
  if (reason !== undefined && normalizedReason === null) {
    return {
      success: false,
      status: 400,
      message: SUSPENSION_REASON_MESSAGE,
    };
  }

  if (!Types.ObjectId.isValid(tenantId)) {
    return { success: false, status: 404, message: "Business not found." };
  }
  const tenant = await tenantModel.findById(tenantId).lean();
  if (!tenant) {
    return { success: false, status: 404, message: "Business not found." };
  }
  if (!tenant.suspendedAt) {
    return { success: true, changed: false };
  }

  const updated = await tenantModel.updateOne(
    { _id: tenant._id, suspendedAt: { $ne: null } },
    { $unset: { suspendedAt: 1, suspendedReason: 1, suspendedBy: 1 } },
  );
  if (updated.modifiedCount === 0) {
    return { success: true, changed: false };
  }

  await recordAudit({
    tenantId,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "business_restored",
    targetType: "tenant",
    targetId: tenantId,
    summary: `Restored ${tenant.name}`,
    ...(normalizedReason && { metadata: { reason: normalizedReason } }),
    ...auditActorFields(actor),
  });

  return { success: true, changed: true };
};
