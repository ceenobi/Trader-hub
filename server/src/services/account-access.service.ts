import { Types } from "mongoose";
import memberModel from "../models/member.model.js";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";

export type ActiveMembership = {
  organizationId: Types.ObjectId;
  role: string;
  status: string;
};

export type SignInBlock =
  | { blocked: false }
  | {
      blocked: true;
      reason: "user_suspended" | "tenant_suspended";
      membership?: { organizationId: string; role: string };
    };

/** The user's active membership, ignoring removed rows. */
export const getActiveMembership = async (
  userId: string,
): Promise<ActiveMembership | null> => {
  const member = await memberModel
    .findOne({ userId, status: { $ne: "removed" } })
    .select("organizationId role status")
    .lean();
  if (!member) return null;
  return {
    organizationId: member.organizationId as Types.ObjectId,
    role: member.role,
    status: member.status ?? "active",
  };
};

/** Fresh tenant suspension lookup, independent of `paymentsSuspendedAt`. */
export const isTenantSuspended = async (
  tenantId: string | Types.ObjectId,
): Promise<boolean> => {
  if (!Types.ObjectId.isValid(tenantId.toString())) return false;
  const exists = await tenantModel.exists({
    _id: new Types.ObjectId(tenantId.toString()),
    suspendedAt: { $exists: true, $ne: null },
  });
  return Boolean(exists);
};

/**
 * Single fresh access check shared by sign-in, the session hook and the
 * middleware. Either an individually suspended account or a member of a
 * suspended business is blocked.
 */
export const getSignInBlock = async (userId: string): Promise<SignInBlock> => {
  if (!Types.ObjectId.isValid(userId)) return { blocked: false };

  const user = await authUserModel
    .findById(userId)
    .select("isSuspended")
    .lean();
  if (!user) return { blocked: false };
  if (user.isSuspended) {
    return { blocked: true, reason: "user_suspended" };
  }

  const membership = await getActiveMembership(userId);
  if (!membership) return { blocked: false };

  const suspended = await isTenantSuspended(membership.organizationId);
  if (!suspended) return { blocked: false };

  return {
    blocked: true,
    reason: "tenant_suspended",
    membership: {
      organizationId: membership.organizationId.toString(),
      role: membership.role,
    },
  };
};
