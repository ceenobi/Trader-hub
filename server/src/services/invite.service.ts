import { hashPassword } from "../libs/password.js";
import { Types } from "mongoose";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import {
  generateResetToken,
  getTokenExpiry,
  hashToken,
} from "../libs/utils.js";
import tenantInviteModel from "../models/tenant-invite.model.js";
import tenantModel from "../models/tenant.model.js";
import userModel from "../models/user.model.js";
import type { InvitableTenantRole, TenantRole } from "../types/tenant.js";
import type { UserRole } from "../types/auth.js";
import { EmailService } from "./email.service.js";

type ServiceError = { success: false; status: number; message: string };

type CreateInviteResult =
  | {
      success: true;
      invite: {
        _id: string;
        email: string;
        role: InvitableTenantRole;
        expiresAt: Date;
        resent: boolean;
      };
    }
  | ServiceError;

type ListInvitesResult =
  | {
      success: true;
      invites: Array<{
        _id: string;
        email: string;
        role: InvitableTenantRole;
        invitedByName: string;
        expiresAt: Date;
        createdAt?: Date;
      }>;
    }
  | ServiceError;

type RevokeInviteResult = { success: true; message: string } | ServiceError;

type GetInviteResult =
  | {
      success: true;
      invite: {
        email: string;
        role: InvitableTenantRole;
        tenantName: string;
        inviterName: string;
        expiresAt: Date;
        accountExists: boolean;
      };
    }
  | ServiceError;

type AcceptedUser = {
  _id: string;
  role: UserRole;
  email: string;
  emailVerified: boolean;
  isOnboarded: boolean;
  tenantId: string;
  tenantRole: TenantRole;
  membershipStatus: "active";
};

type AcceptInviteResult =
  | {
      success: true;
      requiresLogin: boolean;
      alreadyMember: boolean;
      user: AcceptedUser | null;
    }
  | ServiceError;

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const emailMatcher = (email: string) =>
  new RegExp(`^${escapeRegex(email.trim())}$`, "i");

const findUserByEmail = (email: string) =>
  userModel.findOne({ email: emailMatcher(email) });

const pendingInviteExpiry = () => getTokenExpiry(7 * 24 * 60);

const inviteLinkFor = (token: string) => {
  const link = new URL("/invite/accept", env.CLIENT_URL);
  link.searchParams.set("token", token);
  return link.toString();
};

export const createTenantInviteService = async ({
  tenantId,
  invitedById,
  actorRole,
  email,
  role,
}: {
  tenantId: string;
  invitedById: string;
  actorRole: TenantRole;
  email: string;
  role: InvitableTenantRole;
}): Promise<CreateInviteResult> => {
  if (actorRole !== "owner" && actorRole !== "manager") {
    return {
      success: false,
      status: 403,
      message: "Only owners and managers can invite team members.",
    };
  }

  if (role === "manager" && actorRole !== "owner") {
    return {
      success: false,
      status: 403,
      message: "Only the business owner can invite managers.",
    };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const normalizedEmail = email.trim().toLowerCase();
  const [tenant, inviter, existingUser] = await Promise.all([
    tenantModel.findById(tenantObjectId).select("name").lean(),
    userModel
      .findOne({
        _id: new Types.ObjectId(invitedById),
        tenantId: tenantObjectId,
        membershipStatus: "active",
      })
      .select("name")
      .lean(),
    findUserByEmail(normalizedEmail)
      .select("tenantId tenantRole membershipStatus")
      .lean(),
  ]);

  if (!tenant || !inviter) {
    return {
      success: false,
      status: 404,
      message: "Business not found.",
    };
  }

  if (
    existingUser &&
    existingUser.membershipStatus === "active" &&
    existingUser.tenantId?.toString() === tenantId
  ) {
    return {
      success: false,
      status: 409,
      message: "This person is already on your team.",
    };
  }

  if (existingUser && existingUser.membershipStatus === "active") {
    return {
      success: false,
      status: 409,
      message:
        "This email already belongs to another business. A person can only belong to one business.",
    };
  }

  const now = new Date();
  let invite = await tenantInviteModel.findOne({
    tenant: tenantObjectId,
    email: normalizedEmail,
    status: "pending",
  });

  if (invite && invite.expiresAt <= now) {
    invite.status = "expired";
    await invite.save();
    invite = null;
  }

  const token = generateResetToken();
  const tokenHash = hashToken(token);
  const expiresAt = pendingInviteExpiry();
  const resent = Boolean(invite);

  if (invite) {
    invite.tokenHash = tokenHash;
    invite.role = role;
    invite.invitedBy = new Types.ObjectId(invitedById);
    invite.expiresAt = expiresAt;
    await invite.save();
  } else {
    try {
      invite = await tenantInviteModel.create({
        tenant: tenantObjectId,
        email: normalizedEmail,
        role,
        tokenHash,
        invitedBy: new Types.ObjectId(invitedById),
        status: "pending",
        expiresAt,
      });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === 11000
      ) {
        return {
          success: false,
          status: 409,
          message: "An invitation is already pending for this email.",
        };
      }
      throw error;
    }
  }

  await EmailService.sendTenantInviteEmail({
    email: normalizedEmail,
    inviteLink: inviteLinkFor(token),
    inviterName: inviter.name,
    tenantName: tenant.name,
    role,
  });

  logger.info(
    { tenantId, inviteId: invite._id, role, resent },
    "Tenant invitation sent",
  );

  return {
    success: true,
    invite: {
      _id: invite._id.toString(),
      email: invite.email,
      role: invite.role,
      expiresAt: invite.expiresAt,
      resent,
    },
  };
};

export const listTenantInvitesService = async (
  tenantId: string,
): Promise<ListInvitesResult> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const now = new Date();

  await tenantInviteModel.updateMany(
    {
      tenant: tenantObjectId,
      status: "pending",
      expiresAt: { $lte: now },
    },
    { $set: { status: "expired" } },
  );

  const invites = await tenantInviteModel
    .find({ tenant: tenantObjectId, status: "pending" })
    .sort({ createdAt: -1 })
    .lean();

  const inviterIds = [...new Set(invites.map((invite) => invite.invitedBy))];
  const inviters = await userModel
    .find({ _id: { $in: inviterIds } })
    .select("name")
    .lean();
  const inviterNames = new Map(
    inviters.map((inviter) => [inviter._id.toString(), inviter.name]),
  );

  return {
    success: true,
    invites: invites.map((invite) => ({
      _id: invite._id.toString(),
      email: invite.email,
      role: invite.role,
      invitedByName:
        inviterNames.get(invite.invitedBy.toString()) ?? "A team member",
      expiresAt: invite.expiresAt,
      createdAt: invite.createdAt,
    })),
  };
};

export const revokeTenantInviteService = async ({
  tenantId,
  inviteId,
}: {
  tenantId: string;
  inviteId: string;
}): Promise<RevokeInviteResult> => {
  if (!Types.ObjectId.isValid(inviteId)) {
    return {
      success: false,
      status: 400,
      message: "Invalid invitation.",
    };
  }

  const invite = await tenantInviteModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(inviteId),
      tenant: new Types.ObjectId(tenantId),
      status: "pending",
    },
    { $set: { status: "revoked" } },
    { returnDocument: "after" },
  );

  if (!invite) {
    return {
      success: false,
      status: 404,
      message: "Invitation not found or no longer pending.",
    };
  }

  return {
    success: true,
    message: "Invitation revoked.",
  };
};

export const getTenantInviteService = async (
  token: string,
): Promise<GetInviteResult> => {
  if (!token.trim()) {
    return {
      success: false,
      status: 400,
      message: "Invitation token is required.",
    };
  }

  const invite = await tenantInviteModel.findOne({
    tokenHash: hashToken(token.trim()),
    status: "pending",
  });

  if (!invite) {
    return {
      success: false,
      status: 404,
      message: "This invitation is invalid or has already been used.",
    };
  }

  if (invite.expiresAt <= new Date()) {
    invite.status = "expired";
    await invite.save();
    return {
      success: false,
      status: 410,
      message: "This invitation has expired. Ask an owner to send a new one.",
    };
  }

  const [tenant, inviter, existingUser] = await Promise.all([
    tenantModel.findById(invite.tenant).select("name").lean(),
    userModel.findById(invite.invitedBy).select("name").lean(),
    findUserByEmail(invite.email).select("_id").lean(),
  ]);

  return {
    success: true,
    invite: {
      email: invite.email,
      role: invite.role,
      tenantName: tenant?.name ?? "this business",
      inviterName: inviter?.name ?? "A team member",
      expiresAt: invite.expiresAt,
      accountExists: Boolean(existingUser),
    },
  };
};

const claimInvite = async (inviteId: Types.ObjectId) => {
  const claimed = await tenantInviteModel.findOneAndUpdate(
    {
      _id: inviteId,
      status: "pending",
      expiresAt: { $gt: new Date() },
    },
    { $set: { status: "accepted", acceptedAt: new Date() } },
    { returnDocument: "after" },
  );
  return Boolean(claimed);
};

const releaseInvite = async (inviteId: Types.ObjectId) => {
  await tenantInviteModel.updateOne(
    { _id: inviteId, status: "accepted" },
    {
      $set: { status: "pending" },
      $unset: { acceptedAt: 1, acceptedBy: 1 },
    },
  );
};

const toAcceptedUser = (user: {
  _id: Types.ObjectId;
  role: UserRole;
  email: string;
  emailVerified: boolean;
  isOnboarded?: boolean;
  tenantId: Types.ObjectId;
  tenantRole: TenantRole;
}): AcceptedUser => ({
  _id: user._id.toString(),
  role: user.role,
  email: user.email,
  emailVerified: user.emailVerified,
  isOnboarded: user.isOnboarded ?? false,
  tenantId: user.tenantId.toString(),
  tenantRole: user.tenantRole,
  membershipStatus: "active",
});

export const acceptTenantInviteService = async ({
  token,
  name,
  phone,
  password,
  sessionUserId,
}: {
  token: string;
  name?: string;
  phone?: string;
  password?: string;
  sessionUserId?: string;
}): Promise<AcceptInviteResult> => {
  const invite = await tenantInviteModel.findOne({
    tokenHash: hashToken(token.trim()),
    status: "pending",
  });

  if (!invite) {
    return {
      success: false,
      status: 404,
      message: "This invitation is invalid or has already been used.",
    };
  }

  if (invite.expiresAt <= new Date()) {
    invite.status = "expired";
    await invite.save();
    return {
      success: false,
      status: 410,
      message: "This invitation has expired. Ask an owner to send a new one.",
    };
  }

  const existingUser = await findUserByEmail(invite.email);

  if (existingUser?.isSuspended) {
    return {
      success: false,
      status: 403,
      message: "This account is suspended. Contact support for help.",
    };
  }

  if (existingUser) {
    const alreadyMember =
      existingUser.membershipStatus === "active" &&
      existingUser.tenantId?.toString() === invite.tenant.toString();

    if (alreadyMember) {
      const claimed = await claimInvite(invite._id);
      if (!claimed) {
        return {
          success: false,
          status: 409,
          message: "This invitation has already been used.",
        };
      }
      await tenantInviteModel.updateOne(
        { _id: invite._id },
        { $set: { acceptedBy: existingUser._id } },
      );
      return {
        success: true,
        requiresLogin: true,
        alreadyMember: true,
        user: null,
      };
    }

    if (
      existingUser.membershipStatus === "active" &&
      existingUser.tenantId
    ) {
      return {
        success: false,
        status: 409,
        message:
          "This email already belongs to another business. A person can only belong to one business.",
      };
    }

    if (sessionUserId !== existingUser._id.toString()) {
      return {
        success: false,
        status: 401,
        message: "Log in with this email address to accept the invitation.",
      };
    }

    const claimed = await claimInvite(invite._id);
    if (!claimed) {
      return {
        success: false,
        status: 409,
        message: "This invitation has already been used.",
      };
    }

    try {
      existingUser.tenantId = invite.tenant;
      existingUser.tenantRole = invite.role;
      existingUser.membershipStatus = "active";
      existingUser.isOnboarded = true;
      existingUser.emailVerified = true;
      await existingUser.save();
    } catch (error) {
      await releaseInvite(invite._id);
      throw error;
    }

    await tenantInviteModel.updateOne(
      { _id: invite._id },
      { $set: { acceptedBy: existingUser._id } },
    );
    logger.info(
      { tenantId: invite.tenant.toString(), userId: existingUser._id },
      "Existing user joined tenant",
    );

    return {
      success: true,
      requiresLogin: false,
      alreadyMember: false,
      user: toAcceptedUser(existingUser),
    };
  }

  if (!name?.trim() || !phone?.trim() || !password) {
    return {
      success: false,
      status: 400,
      message:
        "Create your account to accept this invitation. Provide your full name, phone number, and password.",
    };
  }

  const phoneInUse = await userModel.findOne({ phone }).select("_id").lean();
  if (phoneInUse) {
    return {
      success: false,
      status: 409,
      message:
        "An account with this phone number already exists. Log in with the invited email instead.",
    };
  }

  const claimed = await claimInvite(invite._id);
  if (!claimed) {
    return {
      success: false,
      status: 409,
      message: "This invitation has already been used.",
    };
  }

  let user;
  try {
    const hashedPassword = await hashPassword(password);
    user = await userModel.create({
      name: name.trim(),
      email: invite.email,
      phone,
      password: hashedPassword,
      emailVerified: true,
      tenantId: invite.tenant,
      tenantRole: invite.role,
      membershipStatus: "active",
      isOnboarded: true,
    });
  } catch (error) {
    await releaseInvite(invite._id);
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      return {
        success: false,
        status: 409,
        message:
          "An account with this email or phone already exists. Try logging in instead.",
      };
    }
    throw error;
  }

  await tenantInviteModel.updateOne(
    { _id: invite._id },
    { $set: { acceptedBy: user._id } },
  );
  logger.info(
    { tenantId: invite.tenant.toString(), userId: user._id },
    "Invited user account created",
  );

  return {
    success: true,
    requiresLogin: false,
    alreadyMember: false,
    user: toAcceptedUser(user),
  };
};
