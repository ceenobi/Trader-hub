import { Types } from "mongoose";
import tenantModel from "../models/tenant.model.js";
import { recordAudit } from "./audit.service.js";
import {
  normalizeOptionalControlReason,
  normalizeRequiredControlReason,
  SUSPENSION_REASON_MESSAGE,
  type SuspensionActor,
  type SuspensionResult,
} from "./tenant-suspension.service.js";

const auditActorFields = (actor: SuspensionActor) => ({
  ...(actor.ip && { ip: actor.ip }),
  ...(actor.userAgent && { userAgent: actor.userAgent }),
});

/**
 * Pauses a business's online payments. Bank transfer, app access and
 * suspension state are left untouched; actor attribution lives in the audit
 * row (no `paymentsSuspendedBy` field in Phase 2).
 */
export const pauseTenantPaymentsService = async ({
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
  const tenant = await tenantModel.findById(tenantId).lean();
  if (!tenant) {
    return { success: false, status: 404, message: "Business not found." };
  }
  if (tenant.paymentsSuspendedAt) {
    return { success: true, changed: false };
  }

  const claimed = await tenantModel.findOneAndUpdate(
    { _id: tenant._id, paymentsSuspendedAt: null },
    {
      $set: {
        paymentsSuspendedAt: new Date(),
        paymentsSuspendedReason: trimmed,
      },
    },
    { returnDocument: "after" },
  );
  if (!claimed) {
    return { success: true, changed: false };
  }

  await recordAudit({
    tenantId,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "business_payments_paused",
    targetType: "tenant",
    targetId: tenantId,
    summary: `Paused online payments for ${tenant.name}`,
    metadata: { reason: trimmed },
    ...auditActorFields(actor),
  });

  return { success: true, changed: true };
};

/**
 * Resumes a business's online payments without touching suspension state.
 * A later lost chargeback inside the 90-day window can pause it again under
 * the existing chargeback rules.
 */
export const resumeTenantPaymentsService = async ({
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
  if (!tenant.paymentsSuspendedAt) {
    return { success: true, changed: false };
  }

  const updated = await tenantModel.updateOne(
    { _id: tenant._id, paymentsSuspendedAt: { $ne: null } },
    { $unset: { paymentsSuspendedAt: 1, paymentsSuspendedReason: 1 } },
  );
  if (updated.modifiedCount === 0) {
    return { success: true, changed: false };
  }

  await recordAudit({
    tenantId,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "business_payments_resumed",
    targetType: "tenant",
    targetId: tenantId,
    summary: `Resumed online payments for ${tenant.name}`,
    ...(normalizedReason && { metadata: { reason: normalizedReason } }),
    ...auditActorFields(actor),
  });

  return { success: true, changed: true };
};
