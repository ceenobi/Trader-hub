import { Types } from "mongoose";
import tenantModel from "../models/tenant.model.js";
import memberModel from "../models/member.model.js";
import { destroyTenantSessions } from "../libs/session.js";
import { recordAudit } from "./audit.service.js";
import type { AuditActorRole } from "../types/audit.js";

export type SuspensionActor = {
  actorId: string | null;
  actorRole: AuditActorRole;
};

type SuspensionResult =
  | { success: true; changed: boolean }
  | { success: false; status: 400 | 404; message: string };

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
  const trimmed = reason.trim();
  if (!trimmed || trimmed.length > 300) {
    return {
      success: false,
      status: 400,
      message: "Enter a reason of up to 300 characters.",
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
  });

  return { success: true, changed: true };
};

/** Clears a business suspension without touching online-payments pause state. */
export const restoreTenantService = async ({
  tenantId,
  actor,
}: {
  tenantId: string;
  actor: SuspensionActor;
}): Promise<SuspensionResult> => {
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

  await tenantModel.updateOne(
    { _id: tenant._id },
    { $unset: { suspendedAt: 1, suspendedReason: 1, suspendedBy: 1 } },
  );
  await recordAudit({
    tenantId,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "business_restored",
    targetType: "tenant",
    targetId: tenantId,
    summary: `Restored ${tenant.name}`,
  });

  return { success: true, changed: true };
};
