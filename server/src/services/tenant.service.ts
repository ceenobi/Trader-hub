import { Types } from "mongoose";
import logger from "../config/logger.js";
import tenantModel from "../models/tenant.model.js";
import userModel from "../models/user.model.js";
import type { TenantRole } from "../types/tenant.js";

type ServiceError = { success: false; status: number; message: string };

export type TenantMember = {
  _id: string;
  name: string;
  email: string;
  phone: string;
  tenantRole: TenantRole;
  emailVerified: boolean;
  lastLoginAt?: Date;
  createdAt?: Date;
  isSelf: boolean;
};

type TenantSummaryResult =
  | {
      success: true;
      tenant: {
        _id: string;
        name: string;
        owner: string;
        role: TenantRole;
        memberCount: number;
      };
    }
  | ServiceError;

type ListMembersResult =
  | { success: true; members: TenantMember[] }
  | ServiceError;

type UpdateMemberRoleResult =
  | { success: true; member: TenantMember }
  | ServiceError;

type RemoveMemberResult = { success: true; message: string } | ServiceError;

const roleRank: Record<TenantRole, number> = {
  owner: 3,
  manager: 2,
  staff: 1,
};

const toMember = (
  user: {
    _id: Types.ObjectId;
    name: string;
    email: string;
    phone: string;
    tenantRole: TenantRole;
    emailVerified: boolean;
    lastLoginAt?: Date;
    createdAt?: Date;
  },
  actorId: string,
): TenantMember => ({
  _id: user._id.toString(),
  name: user.name,
  email: user.email,
  phone: user.phone,
  tenantRole: user.tenantRole,
  emailVerified: user.emailVerified,
  lastLoginAt: user.lastLoginAt,
  createdAt: user.createdAt,
  isSelf: user._id.toString() === actorId,
});

export const getTenantSummaryService = async (
  tenantId: string,
  actorId: string,
): Promise<TenantSummaryResult> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const [tenant, actor, memberCount] = await Promise.all([
    tenantModel.findById(tenantObjectId).select("name owner").lean(),
    userModel
      .findOne({ _id: new Types.ObjectId(actorId), tenantId: tenantObjectId })
      .select("tenantRole")
      .lean(),
    userModel.countDocuments({
      tenantId: tenantObjectId,
      membershipStatus: "active",
    }),
  ]);

  if (!tenant || !actor) {
    return {
      success: false,
      status: 404,
      message: "Business not found.",
    };
  }

  return {
    success: true,
    tenant: {
      _id: tenant._id.toString(),
      name: tenant.name,
      owner: tenant.owner.toString(),
      role: actor.tenantRole,
      memberCount,
    },
  };
};

export const listTenantMembersService = async (
  tenantId: string,
  actorId: string,
): Promise<ListMembersResult> => {
  const members = await userModel
    .find({
      tenantId: new Types.ObjectId(tenantId),
      membershipStatus: "active",
    })
    .select("name email phone tenantRole emailVerified lastLoginAt createdAt")
    .lean();

  if (members.length === 0) {
    return {
      success: false,
      status: 404,
      message: "Business not found.",
    };
  }

  return {
    success: true,
    members: members
      .map((member) => toMember(member, actorId))
      .sort((first, second) => {
        const rankDifference =
          roleRank[second.tenantRole] - roleRank[first.tenantRole];
        if (rankDifference !== 0) return rankDifference;
        return (
          (first.createdAt?.getTime() ?? 0) - (second.createdAt?.getTime() ?? 0)
        );
      }),
  };
};

export const updateTenantMemberRoleService = async ({
  tenantId,
  actorId,
  actorRole,
  targetUserId,
  role,
}: {
  tenantId: string;
  actorId: string;
  actorRole: TenantRole;
  targetUserId: string;
  role: "manager" | "staff";
}): Promise<UpdateMemberRoleResult> => {
  if (actorRole !== "owner") {
    return {
      success: false,
      status: 403,
      message: "Only the business owner can change team roles.",
    };
  }

  if (targetUserId === actorId) {
    return {
      success: false,
      status: 400,
      message: "You cannot change your own role.",
    };
  }

  if (!Types.ObjectId.isValid(targetUserId)) {
    return {
      success: false,
      status: 400,
      message: "Invalid team member.",
    };
  }

  const target = await userModel.findOne({
    _id: new Types.ObjectId(targetUserId),
    tenantId: new Types.ObjectId(tenantId),
    membershipStatus: "active",
  });

  if (!target) {
    return {
      success: false,
      status: 404,
      message: "Team member not found.",
    };
  }

  if (target.tenantRole === "owner") {
    return {
      success: false,
      status: 403,
      message: "The business owner’s role cannot be changed.",
    };
  }

  target.tenantRole = role;
  await target.save();
  logger.info(
    { tenantId, targetUserId, role, actorId },
    "Tenant member role updated",
  );

  return {
    success: true,
    member: toMember(target, actorId),
  };
};

export const removeTenantMemberService = async ({
  tenantId,
  actorId,
  actorRole,
  targetUserId,
}: {
  tenantId: string;
  actorId: string;
  actorRole: TenantRole;
  targetUserId: string;
}): Promise<RemoveMemberResult> => {
  if (actorRole === "staff") {
    return {
      success: false,
      status: 403,
      message: "Staff members cannot remove team members.",
    };
  }

  if (targetUserId === actorId) {
    return {
      success: false,
      status: 400,
      message: "You cannot remove yourself from the business.",
    };
  }

  if (!Types.ObjectId.isValid(targetUserId)) {
    return {
      success: false,
      status: 400,
      message: "Invalid team member.",
    };
  }

  const target = await userModel.findOne({
    _id: new Types.ObjectId(targetUserId),
    tenantId: new Types.ObjectId(tenantId),
    membershipStatus: "active",
  });

  if (!target) {
    return {
      success: false,
      status: 404,
      message: "Team member not found.",
    };
  }

  if (target.tenantRole === "owner") {
    return {
      success: false,
      status: 403,
      message: "The business owner cannot be removed.",
    };
  }

  if (actorRole === "manager" && target.tenantRole !== "staff") {
    return {
      success: false,
      status: 403,
      message: "Managers can only remove staff members.",
    };
  }

  target.membershipStatus = "removed";
  await target.save();
  logger.info(
    { tenantId, targetUserId, actorId },
    "Tenant member removed",
  );

  return {
    success: true,
    message: "Team member removed.",
  };
};
