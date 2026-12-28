import { Types } from "mongoose";
import authUserModel from "../models/auth-user.model.js";
import { authDb } from "../config/auth.js";
import { idVariants } from "../libs/object-id.js";
import { normalizeEmail } from "../libs/email-normalize.js";
import { destroyUserSessions } from "../libs/session.js";
import { grantAdmin } from "../scripts/admin-grant.js";
import { recordAudit } from "./audit.service.js";
import {
  normalizeOptionalControlReason,
  normalizeRequiredControlReason,
  SUSPENSION_REASON_MESSAGE,
  type SuspensionActor,
} from "./tenant-suspension.service.js";
import {
  STAFF_ROLES,
  isStaffRole,
  type StaffRole,
} from "../types/auth.js";

const STAFF_SELECT =
  "name email role isSuspended twoFactorEnabled emailVerified lastLoginAt createdAt";

export type AdminStaffListItem = {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  isSuspended: boolean;
  twoFactorEnabled: boolean;
  emailVerified: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
};

export type ListAdminStaffQuery = {
  search?: string;
  role?: StaffRole;
  status?: "active" | "suspended";
  page: number;
  limit: number;
};

export type StaffMutationResult =
  | { success: true; changed: boolean }
  | { success: false; status: 400 | 404 | 409; message: string };

export type CreateAdminStaffResult =
  | { success: true; staff: AdminStaffListItem; oneTimePassword: string }
  | { success: false; status: 400 | 409 | 500; message: string };

type StaffUserRow = {
  _id: Types.ObjectId;
  name: string;
  email: string;
  role?: string | null;
  isSuspended?: boolean | null;
  twoFactorEnabled?: boolean | null;
  emailVerified?: boolean | null;
  lastLoginAt?: Date | null;
  createdAt: Date;
};

type EligibleStaff = StaffUserRow & { role: StaffRole };

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const auditActorFields = (actor: SuspensionActor) => ({
  ...(actor.ip && { ip: actor.ip }),
  ...(actor.userAgent && { userAgent: actor.userAgent }),
});

const toStaffItem = (user: StaffUserRow & { role: StaffRole }): AdminStaffListItem => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
  role: user.role,
  isSuspended: user.isSuspended === true,
  twoFactorEnabled: user.twoFactorEnabled === true,
  emailVerified: user.emailVerified === true,
  lastLoginAt: user.lastLoginAt ?? null,
  createdAt: user.createdAt,
});

/** Raw member lookup that handles both ObjectId and legacy string userIds. */
const hasMemberRow = async (userId: string): Promise<boolean> => {
  const row = await authDb
    .collection("member")
    .findOne(
      { userId: { $in: idVariants(userId) } },
      { projection: { _id: 1 } },
    );
  return Boolean(row);
};

/** Every member userId variant, so staff-role tenant members never appear. */
const memberUserExclusion = async (): Promise<Array<Types.ObjectId | string>> => {
  const ids = await authDb.collection("member").distinct("userId");
  const unique = new Map<string, Types.ObjectId | string>();
  for (const id of ids) {
    const value = String(id);
    for (const variant of idVariants(value)) {
      unique.set(`${typeof variant}:${String(variant)}`, variant);
    }
  }
  return [...unique.values()];
};

/** A platform staff account must hold a staff role and have zero member rows. */
const findEligibleStaff = async (
  userId: string,
): Promise<EligibleStaff | null> => {
  if (!Types.ObjectId.isValid(userId)) return null;
  const user = (await authUserModel
    .findById(userId)
    .select(STAFF_SELECT)
    .lean()) as StaffUserRow | null;
  if (!user || !isStaffRole(user.role)) return null;
  if (await hasMemberRow(userId)) return null;
  return { ...user, role: user.role };
};

/** True when another active, member-less super_admin still exists. */
const hasOtherActiveSuperAdmin = async (
  excludeUserId: string,
): Promise<boolean> => {
  const candidates = await authUserModel
    .find({
      _id: { $ne: new Types.ObjectId(excludeUserId) },
      role: "super_admin",
      isSuspended: { $ne: true },
    })
    .select("_id")
    .lean();
  if (candidates.length === 0) return false;
  const rows = await Promise.all(
    candidates.map((candidate) => hasMemberRow(candidate._id.toString())),
  );
  return rows.some((hasMember) => !hasMember);
};

const notFoundResult = {
  success: false as const,
  status: 404 as const,
  message: "Staff account not found.",
};

export const listAdminStaff = async (
  query: ListAdminStaffQuery,
): Promise<{
  items: AdminStaffListItem[];
  total: number;
  page: number;
  limit: number;
}> => {
  const role =
    query.role === "admin" || query.role === "super_admin"
      ? query.role
      : undefined;
  const status =
    query.status === "active" || query.status === "suspended"
      ? query.status
      : undefined;
  const search =
    typeof query.search === "string" && query.search.length > 0
      ? query.search
      : undefined;
  const excluded = await memberUserExclusion();
  const filter: Record<string, unknown> = {
    role: role ? { $eq: role } : { $in: [...STAFF_ROLES] },
    ...(excluded.length > 0 && { _id: { $nin: excluded } }),
    ...(status === "active"
      ? { isSuspended: { $ne: true } }
      : status === "suspended"
        ? { isSuspended: true }
        : {}),
  };
  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: regex }, { email: regex }];
  }

  const [users, total] = await Promise.all([
    authUserModel
      .find(filter)
      .select(STAFF_SELECT)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean() as Promise<StaffUserRow[]>,
    authUserModel.countDocuments(filter),
  ]);

  return {
    items: users
      .filter((user): user is StaffUserRow & { role: StaffRole } =>
        isStaffRole(user.role),
      )
      .map(toStaffItem),
    total,
    page: query.page,
    limit: query.limit,
  };
};

/**
 * Creates a new member-less staff account with a generated one-time password.
 * The password is returned once to the caller and never written to audit rows.
 */
export const createAdminStaff = async ({
  name,
  email,
  role,
  actor,
}: {
  name: string;
  email: string;
  role: StaffRole;
  actor: SuspensionActor;
}): Promise<CreateAdminStaffResult> => {
  const normalizedEmail = normalizeEmail(email);
  const existing = await authUserModel
    .findOne({ email: normalizedEmail })
    .select("_id")
    .lean();
  if (existing) {
    return {
      success: false,
      status: 409,
      message: "An account with this email already exists.",
    };
  }

  const result = await grantAdmin({
    email: normalizedEmail,
    name: name.trim(),
    role,
    existingAccount: "refuse",
    actor,
    auditAction: "staff_created",
  });

  if (result.action !== "create" || !result.oneTimePassword || !result.userId) {
    return {
      success: false,
      status: result.action === "refuse" ? 409 : 500,
      message:
        result.action === "refuse"
          ? result.message
          : "Staff account could not be created.",
    };
  }

  // Better Auth's sign-up creates a session row even though the API caller
  // never receives its cookie. Drop it so a generated-password hand-off can
  // never be paired with an already-minted session.
  await destroyUserSessions(result.userId);

  const user = (await authUserModel
    .findById(result.userId)
    .select(STAFF_SELECT)
    .lean()) as StaffUserRow | null;
  if (!user || !isStaffRole(user.role)) {
    return {
      success: false,
      status: 500,
      message: "Staff account could not be loaded.",
    };
  }

  return {
    success: true,
    staff: toStaffItem({ ...user, role: user.role }),
    oneTimePassword: result.oneTimePassword,
  };
};

export const promoteStaffService = async ({
  userId,
  reason,
  actor,
}: {
  userId: string;
  actor: SuspensionActor;
  reason?: string;
}): Promise<StaffMutationResult> => {
  const normalizedReason = normalizeOptionalControlReason(reason);
  if (reason !== undefined && normalizedReason === null) {
    return { success: false, status: 400, message: SUSPENSION_REASON_MESSAGE };
  }

  const target = await findEligibleStaff(userId);
  if (!target) return notFoundResult;
  if (target.role === "super_admin") {
    return { success: true, changed: false };
  }

  const updated = await authUserModel
    .findOneAndUpdate(
      { _id: target._id, role: "admin" },
      { $set: { role: "super_admin" } },
      { returnDocument: "after" },
    )
    .select("_id")
    .lean();
  if (!updated) return { success: true, changed: false };

  await destroyUserSessions(userId);
  await recordAudit({
    tenantId: null,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "staff_promoted",
    targetType: "user",
    targetId: userId,
    summary: `Promoted ${target.email} to super_admin`,
    metadata: {
      from: "admin",
      to: "super_admin",
      ...(normalizedReason && { reason: normalizedReason }),
    },
    ...auditActorFields(actor),
  });
  return { success: true, changed: true };
};

export const demoteStaffService = async ({
  userId,
  reason,
  actor,
}: {
  userId: string;
  actor: SuspensionActor;
  reason?: string;
}): Promise<StaffMutationResult> => {
  const normalizedReason = normalizeOptionalControlReason(reason);
  if (reason !== undefined && normalizedReason === null) {
    return { success: false, status: 400, message: SUSPENSION_REASON_MESSAGE };
  }

  const target = await findEligibleStaff(userId);
  if (!target) return notFoundResult;
  if (target._id.toString() === actor.actorId) {
    return {
      success: false,
      status: 400,
      message: "You cannot demote your own account.",
    };
  }
  if (target.role !== "super_admin") {
    return { success: true, changed: false };
  }
  if (!(await hasOtherActiveSuperAdmin(userId))) {
    return {
      success: false,
      status: 400,
      message: "Cannot demote the last active super admin.",
    };
  }

  const updated = await authUserModel
    .findOneAndUpdate(
      { _id: target._id, role: "super_admin" },
      { $set: { role: "admin" } },
      { returnDocument: "after" },
    )
    .select("_id")
    .lean();
  if (!updated) return { success: true, changed: false };

  await destroyUserSessions(userId);
  await recordAudit({
    tenantId: null,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "staff_demoted",
    targetType: "user",
    targetId: userId,
    summary: `Moved ${target.email} from super_admin to admin`,
    metadata: {
      from: "super_admin",
      to: "admin",
      ...(normalizedReason && { reason: normalizedReason }),
    },
    ...auditActorFields(actor),
  });
  return { success: true, changed: true };
};

export const suspendStaffService = async ({
  userId,
  reason,
  actor,
}: {
  userId: string;
  reason: string;
  actor: SuspensionActor;
}): Promise<StaffMutationResult> => {
  const trimmed = normalizeRequiredControlReason(reason);
  if (!trimmed) {
    return { success: false, status: 400, message: SUSPENSION_REASON_MESSAGE };
  }

  const target = await findEligibleStaff(userId);
  if (!target) return notFoundResult;
  if (target._id.toString() === actor.actorId) {
    return {
      success: false,
      status: 400,
      message: "You cannot suspend your own account.",
    };
  }
  if (target.isSuspended === true) {
    return { success: true, changed: false };
  }
  if (
    target.role === "super_admin" &&
    !(await hasOtherActiveSuperAdmin(userId))
  ) {
    return {
      success: false,
      status: 400,
      message: "Cannot suspend the last active super admin.",
    };
  }

  const claimed = await authUserModel
    .findOneAndUpdate(
      { _id: target._id, isSuspended: { $ne: true } },
      { $set: { isSuspended: true } },
      { returnDocument: "after" },
    )
    .select("_id")
    .lean();
  if (!claimed) return { success: true, changed: false };

  await destroyUserSessions(userId);
  await recordAudit({
    tenantId: null,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "staff_suspended",
    targetType: "user",
    targetId: userId,
    summary: `Suspended staff account ${target.email}`,
    metadata: { reason: trimmed, role: target.role },
    ...auditActorFields(actor),
  });
  return { success: true, changed: true };
};

export const restoreStaffService = async ({
  userId,
  reason,
  actor,
}: {
  userId: string;
  actor: SuspensionActor;
  reason?: string;
}): Promise<StaffMutationResult> => {
  const normalizedReason = normalizeOptionalControlReason(reason);
  if (reason !== undefined && normalizedReason === null) {
    return { success: false, status: 400, message: SUSPENSION_REASON_MESSAGE };
  }

  const target = await findEligibleStaff(userId);
  if (!target) return notFoundResult;
  if (target.isSuspended !== true) {
    return { success: true, changed: false };
  }

  const updated = await authUserModel.findOneAndUpdate(
    { _id: target._id, isSuspended: true },
    { $set: { isSuspended: false } },
    { returnDocument: "after" },
  );
  if (!updated) return { success: true, changed: false };

  await recordAudit({
    tenantId: null,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "staff_restored",
    targetType: "user",
    targetId: userId,
    summary: `Restored staff account ${target.email}`,
    metadata: {
      role: target.role,
      ...(normalizedReason && { reason: normalizedReason }),
    },
    ...auditActorFields(actor),
  });
  return { success: true, changed: true };
};

export const revokeStaffSessionsService = async ({
  userId,
  reason,
  actor,
}: {
  userId: string;
  actor: SuspensionActor;
  reason?: string;
}): Promise<StaffMutationResult> => {
  const normalizedReason = normalizeOptionalControlReason(reason);
  if (reason !== undefined && normalizedReason === null) {
    return { success: false, status: 400, message: SUSPENSION_REASON_MESSAGE };
  }

  const target = await findEligibleStaff(userId);
  if (!target) return notFoundResult;
  if (target._id.toString() === actor.actorId) {
    return {
      success: false,
      status: 400,
      message: "You cannot revoke your own sessions from staff management.",
    };
  }

  const deleted = await destroyUserSessions(userId);
  if (deleted === 0) return { success: true, changed: false };

  await recordAudit({
    tenantId: null,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "staff_sessions_revoked",
    targetType: "user",
    targetId: userId,
    summary: `Revoked staff sessions for ${target.email}`,
    metadata: {
      sessions: deleted,
      ...(normalizedReason && { reason: normalizedReason }),
    },
    ...auditActorFields(actor),
  });
  return { success: true, changed: true };
};

export const resetStaffTwoFactorService = async ({
  userId,
  reason,
  actor,
}: {
  userId: string;
  reason: string;
  actor: SuspensionActor;
}): Promise<StaffMutationResult> => {
  const trimmed = normalizeRequiredControlReason(reason);
  if (!trimmed) {
    return { success: false, status: 400, message: SUSPENSION_REASON_MESSAGE };
  }

  const target = await findEligibleStaff(userId);
  if (!target) return notFoundResult;
  if (target._id.toString() === actor.actorId) {
    return {
      success: false,
      status: 400,
      message: "You cannot reset your own two-factor authentication.",
    };
  }

  const twoFactorCollection = authDb.collection("twoFactor");
  const existingEnrollment = await twoFactorCollection.findOne(
    { userId: { $in: idVariants(userId) } },
    { projection: { _id: 1 } },
  );
  const wasEnabled = target.twoFactorEnabled === true;
  if (!wasEnabled && !existingEnrollment) {
    return { success: true, changed: false };
  }

  await Promise.all([
    authUserModel.updateOne(
      { _id: target._id },
      { $set: { twoFactorEnabled: false } },
    ),
    twoFactorCollection.deleteMany({ userId: { $in: idVariants(userId) } }),
    // Pending 2FA challenges and trusted-device records carry the user id as
    // their verification value; remove them so reset also invalidates trust.
    authDb
      .collection("verification")
      .deleteMany({ value: { $in: idVariants(userId) } }),
    destroyUserSessions(userId),
  ]);

  await recordAudit({
    tenantId: null,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "staff_two_factor_reset",
    targetType: "user",
    targetId: userId,
    summary: `Reset two-factor authentication for ${target.email}`,
    metadata: { reason: trimmed },
    ...auditActorFields(actor),
  });
  return { success: true, changed: true };
};
