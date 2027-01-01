import { Types } from "mongoose";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import { auth, authDb } from "../config/auth.js";
import { idVariants } from "../libs/object-id.js";
import { generateResetToken, hashToken } from "../libs/utils.js";
import authUserModel from "../models/auth-user.model.js";
import invitationModel from "../models/invitation.model.js";
import memberModel from "../models/member.model.js";
import tenantModel from "../models/tenant.model.js";
import type { InvitableTenantRole, TenantRole } from "../types/tenant.js";
import type { UserRole } from "../types/auth.js";
import { EmailService } from "./email.service.js";
import { createNotification } from "./notification-feed.service.js";
import { recordAudit } from "./audit.service.js";
import {
  acceptsActiveVersion,
  BETA_AGREEMENT_REQUIRED_MESSAGE,
  resolveBetaAgreement,
  type ActiveBetaAgreement,
} from "../libs/beta-agreement.js";
import {
  isStoreInScope,
  storeAccessDenied,
  storeIdStrings,
  storeNamesFor,
  validateStoreSelection,
  type StoreScope,
} from "../libs/store-scope.js";

type ServiceError = { success: false; status: number; message: string };

type CreateInviteResult =
  | {
      success: true;
      invite: {
        _id: string;
        email: string;
        role: InvitableTenantRole;
        storeIds: string[];
        storeNames: string[];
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
        storeIds: string[];
        storeNames: string[];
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
        storeNames: string[];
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
      authResponse?: globalThis.Response;
    }
  | ServiceError;

const pendingInviteExpiry = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

const inviteLinkFor = (token: string) => {
  const link = new URL("/invite/accept", env.CLIENT_URL);
  link.searchParams.set("token", token);
  return link.toString();
};

const findUserByEmail = (email: string) =>
  authUserModel.findOne({ email: email.trim().toLowerCase() });

const toAcceptedUser = async (userId: string): Promise<AcceptedUser | null> => {
  const user = await authUserModel.findById(userId).lean();
  if (!user) return null;
  const member = await memberModel.findOne({ userId }).lean();
  return {
    _id: user._id.toString(),
    role: (user.role as UserRole) ?? "user",
    email: user.email,
    emailVerified: user.emailVerified,
    isOnboarded: user.isOnboarded ?? false,
    tenantId: member?.organizationId?.toString() ?? "",
    tenantRole: member?.role ?? "staff",
    membershipStatus: "active",
  };
};

export const createTenantInviteService = async ({
  tenantId,
  invitedById,
  actorRole,
  actorScope,
  email,
  role,
  storeIds,
}: {
  tenantId: string;
  invitedById: string;
  actorRole: TenantRole;
  actorScope: StoreScope;
  email: string;
  role: InvitableTenantRole;
  storeIds: string[];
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

  const normalizedEmail = email.trim().toLowerCase();
  const [tenant, inviter, existingUser] = await Promise.all([
    tenantModel.findById(tenantId).select("name").lean(),
    authUserModel.findById(invitedById).select("name").lean(),
    findUserByEmail(normalizedEmail).lean(),
  ]);

  if (!tenant || !inviter) {
    return { success: false, status: 404, message: "Business not found." };
  }

  const selection = await validateStoreSelection(tenantId, storeIds);
  if (!selection.success) return selection;

  // A scoped manager may only grant locations they can access themselves.
  if (
    actorRole === "manager" &&
    selection.storeIds.some((id) => !isStoreInScope(actorScope, id))
  ) {
    return storeAccessDenied();
  }

  if (existingUser) {
    const membership = await memberModel
      .findOne({ userId: existingUser._id.toString() })
      .lean();
    if (
      membership?.status === "active" &&
      membership.organizationId.toString() === tenantId
    ) {
      return {
        success: false,
        status: 409,
        message: "This person is already on your team.",
      };
    }
    if (membership?.status === "active") {
      return {
        success: false,
        status: 409,
        message:
          "This email already belongs to another business. A person can only belong to one business.",
      };
    }
  }

  const now = new Date();
  let invite = await invitationModel.findOne({
    organizationId: tenantId,
    email: normalizedEmail,
    status: "pending",
  });

  if (invite && invite.expiresAt <= now) {
    invite.status = "canceled";
    await invite.save();
    invite = null;
  }

  const token = generateResetToken();
  const tokenHash = hashToken(token);
  const expiresAt = pendingInviteExpiry();
  const resent = Boolean(invite);
  const storeObjectIds = selection.storeIds.map((id) => new Types.ObjectId(id));

  if (invite) {
    invite.role = role;
    invite.inviterId = new Types.ObjectId(invitedById);
    invite.expiresAt = expiresAt;
    invite.storeIds = storeObjectIds;
    invite.set("tokenHash", tokenHash);
    await invite.save();
  } else {
    invite = await invitationModel.create({
      organizationId: new Types.ObjectId(tenantId),
      email: normalizedEmail,
      role,
      inviterId: new Types.ObjectId(invitedById),
      status: "pending",
      expiresAt,
      tokenHash,
      storeIds: storeObjectIds,
    });
  }

  await EmailService.sendTenantInviteEmail({
    email: normalizedEmail,
    inviteLink: inviteLinkFor(token),
    inviterName: inviter.name,
    tenantName: tenant.name,
    role,
    storeNames: selection.storeNames,
    tenantId,
  });

  logger.info(
    {
      tenantId,
      inviteId: invite._id,
      role,
      storeIds: selection.storeIds,
      resent,
    },
    "Tenant invitation sent",
  );

  await recordAudit({
    tenantId,
    actorId: invitedById,
    actorRole,
    action: "member_invited",
    targetType: "invitation",
    targetId: invite._id.toString(),
    summary: `${resent ? "Re-sent" : "Sent"} an invitation to ${normalizedEmail} as ${role}`,
    metadata: {
      role,
      resent,
      storeIds: selection.storeIds.join(","),
    },
  });

  return {
    success: true,
    invite: {
      _id: invite._id.toString(),
      email: invite.email,
      role: invite.role,
      storeIds: selection.storeIds,
      storeNames: selection.storeNames,
      expiresAt: invite.expiresAt,
      resent,
    },
  };
};

export const listTenantInvitesService = async (
  tenantId: string,
  actorRole: TenantRole,
  actorScope: StoreScope,
): Promise<ListInvitesResult> => {
  const now = new Date();

  await invitationModel.updateMany(
    { organizationId: tenantId, status: "pending", expiresAt: { $lte: now } },
    { $set: { status: "canceled" } },
  );

  const allInvites = await invitationModel
    .find({ organizationId: tenantId, status: "pending" })
    .sort({ createdAt: -1 })
    .lean();

  // Scoped managers only see invitations whose locations are inside their
  // own scope; legacy invitations without stores stay owner-visible only.
  const invites =
    actorRole === "owner" || actorScope === null
      ? allInvites
      : allInvites.filter((invite) => {
          const assigned = storeIdStrings(invite.storeIds);
          return (
            assigned.length > 0 &&
            assigned.every((id) => isStoreInScope(actorScope, id))
          );
        });

  const inviterIds = [...new Set(invites.map((invite) => invite.inviterId))];
  const inviters = await authUserModel
    .find({ _id: { $in: inviterIds.map((id) => new Types.ObjectId(id)) } })
    .select("name")
    .lean();
  const inviterNames = new Map(
    inviters.map((inviter) => [inviter._id.toString(), inviter.name]),
  );

  const allStoreIds = [
    ...new Set(
      invites.flatMap((invite) => storeIdStrings(invite.storeIds)),
    ),
  ];
  const storeNames = await storeNamesFor(tenantId, allStoreIds);

  return {
    success: true,
    invites: invites.map((invite) => {
      const assigned = storeIdStrings(invite.storeIds);
      return {
        _id: invite._id.toString(),
        email: invite.email,
        role: invite.role,
        storeIds: assigned,
        storeNames: assigned.map(
          (id) => storeNames.get(id) ?? "Archived location",
        ),
        invitedByName:
          inviterNames.get(invite.inviterId.toString()) ?? "A team member",
        expiresAt: invite.expiresAt,
        createdAt: invite.createdAt,
      };
    }),
  };
};

export const revokeTenantInviteService = async ({
  tenantId,
  inviteId,
  actorRole,
  actorScope,
}: {
  tenantId: string;
  inviteId: string;
  actorRole: TenantRole;
  actorScope: StoreScope;
}): Promise<RevokeInviteResult> => {
  if (!Types.ObjectId.isValid(inviteId)) {
    return { success: false, status: 400, message: "Invalid invitation." };
  }

  const invite = await invitationModel.findOne({
    _id: new Types.ObjectId(inviteId),
    organizationId: tenantId,
    status: "pending",
  });

  if (!invite) {
    return {
      success: false,
      status: 404,
      message: "Invitation not found or no longer pending.",
    };
  }

  if (actorRole !== "owner" && actorScope !== null) {
    const assigned = storeIdStrings(invite.storeIds);
    if (
      assigned.length === 0 ||
      assigned.some((id) => !isStoreInScope(actorScope, id))
    ) {
      return storeAccessDenied();
    }
  }

  invite.status = "canceled";
  await invite.save();

  return { success: true, message: "Invitation revoked." };
};

const findByToken = (token: string) =>
  invitationModel.findOne({
    tokenHash: hashToken(token.trim()),
    status: "pending",
  });

export const getTenantInviteService = async (
  token: string,
): Promise<GetInviteResult> => {
  if (!token.trim()) {
    return { success: false, status: 400, message: "Invitation token is required." };
  }

  const invite = await findByToken(token);
  if (!invite) {
    return {
      success: false,
      status: 404,
      message: "This invitation is invalid or has already been used.",
    };
  }

  if (invite.expiresAt <= new Date()) {
    invite.status = "canceled";
    await invite.save();
    return {
      success: false,
      status: 410,
      message: "This invitation has expired. Ask an owner to send a new one.",
    };
  }

  const [tenant, inviter, existingUser, storeNames] = await Promise.all([
    tenantModel.findById(invite.organizationId).select("name").lean(),
    authUserModel.findById(invite.inviterId).select("name").lean(),
    findUserByEmail(invite.email).select("_id").lean(),
    storeNamesFor(
      invite.organizationId.toString(),
      storeIdStrings(invite.storeIds),
    ),
  ]);

  return {
    success: true,
    invite: {
      email: invite.email,
      role: invite.role,
      tenantName: tenant?.name ?? "this business",
      inviterName: inviter?.name ?? "A team member",
      storeNames: storeIdStrings(invite.storeIds).map(
        (id) => storeNames.get(id) ?? "Archived location",
      ),
      expiresAt: invite.expiresAt,
      accountExists: Boolean(existingUser),
    },
  };
};

type AgreementEvidence = {
  version: string;
  acceptedAt: Date;
};

const claimInvite = async (
  inviteId: Types.ObjectId,
  evidence?: AgreementEvidence,
) => {
  const acceptedAt = evidence?.acceptedAt ?? new Date();
  const claimed = await invitationModel.findOneAndUpdate(
    { _id: inviteId, status: "pending", expiresAt: { $gt: new Date() } },
    {
      $set: {
        status: "accepted",
        acceptedAt,
        ...(evidence && {
          betaAgreementVersion: evidence.version,
          betaAgreementAcceptedAt: evidence.acceptedAt,
        }),
      },
    },
    { returnDocument: "after" },
  );
  return Boolean(claimed);
};

const releaseInvite = async (inviteId: Types.ObjectId) => {
  await invitationModel.updateOne(
    { _id: inviteId, status: "accepted" },
    {
      $set: { status: "pending" },
      $unset: {
        acceptedAt: 1,
        betaAgreementVersion: 1,
        betaAgreementAcceptedAt: 1,
      },
    },
  );
};

const agreementEvidenceFor = (
  activeAgreement: ActiveBetaAgreement,
): AgreementEvidence | undefined =>
  activeAgreement.enabled
    ? { version: activeAgreement.version, acceptedAt: new Date() }
    : undefined;

const userAgreementFields = (evidence?: AgreementEvidence) =>
  evidence
    ? {
        betaAgreementVersion: evidence.version,
        betaAgreementAcceptedAt: evidence.acceptedAt,
      }
    : {};

/** One business per user: creates the row, or reactivates a removed one. */
const upsertMember = async (
  organizationId: Types.ObjectId,
  userId: string,
  role: TenantRole,
  storeIds?: Types.ObjectId[],
) => {
  const existing = await memberModel.findOne({ userId });
  if (existing) {
    existing.organizationId = organizationId;
    existing.role = role;
    existing.status = "active";
    existing.removedAt = undefined;
    if (storeIds !== undefined) existing.storeIds = storeIds;
    await existing.save();
    return;
  }
  await memberModel.create({
    organizationId,
    userId,
    role,
    status: "active",
    ...(storeIds !== undefined && { storeIds }),
  });
};

export const acceptTenantInviteService = async ({
  token,
  name,
  phone,
  password,
  sessionUserId,
  betaAgreementVersion,
  activeAgreement = resolveBetaAgreement(env.BETA_AGREEMENT_VERSION),
}: {
  token: string;
  name?: string;
  phone?: string;
  password?: string;
  sessionUserId?: string;
  betaAgreementVersion?: string;
  activeAgreement?: ActiveBetaAgreement;
}): Promise<AcceptInviteResult> => {
  const invite = await findByToken(token);
  if (!invite) {
    return {
      success: false,
      status: 404,
      message: "This invitation is invalid or has already been used.",
    };
  }

  if (invite.expiresAt <= new Date()) {
    invite.status = "canceled";
    await invite.save();
    return {
      success: false,
      status: 410,
      message: "This invitation has expired. Ask an owner to send a new one.",
    };
  }

  // Enforce acceptance before any claim, user lookup, or account creation so a
  // missing/wrong version leaves the invitation pending and untouched.
  if (
    activeAgreement.enabled &&
    !acceptsActiveVersion(activeAgreement, betaAgreementVersion)
  ) {
    return {
      success: false,
      status: 400,
      message: BETA_AGREEMENT_REQUIRED_MESSAGE,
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
    const userId = existingUser._id.toString();
    const membership = await memberModel.findOne({ userId }).lean();
    const alreadyMember =
      membership?.status === "active" &&
      membership.organizationId.toString() === invite.organizationId.toString();

    if (alreadyMember) {
      const evidence = agreementEvidenceFor(activeAgreement);
      if (!(await claimInvite(invite._id, evidence))) {
        return {
          success: false,
          status: 409,
          message: "This invitation has already been used.",
        };
      }
      if (evidence) {
        try {
          await authUserModel.updateOne(
            { _id: existingUser._id },
            { $set: userAgreementFields(evidence) },
          );
        } catch (error) {
          await releaseInvite(invite._id);
          throw error;
        }
      }
      await recordAudit({
        tenantId: invite.organizationId.toString(),
        actorId: userId,
        action: "invite_accepted",
        targetType: "invitation",
        targetId: invite._id.toString(),
        summary: "Opened an invitation they had already accepted",
        metadata: { role: invite.role, alreadyMember: true },
      });
      return {
        success: true,
        requiresLogin: true,
        alreadyMember: true,
        user: null,
      };
    }

    if (membership?.status === "active") {
      return {
        success: false,
        status: 409,
        message:
          "This email already belongs to another business. A person can only belong to one business.",
      };
    }

    if (sessionUserId !== userId) {
      return {
        success: false,
        status: 401,
        message: "Log in with this email address to accept the invitation.",
      };
    }

    const evidence = agreementEvidenceFor(activeAgreement);
    if (!(await claimInvite(invite._id, evidence))) {
      return {
        success: false,
        status: 409,
        message: "This invitation has already been used.",
      };
    }

    try {
      await upsertMember(
        invite.organizationId,
        userId,
        invite.role,
        invite.storeIds,
      );
      await authUserModel.updateOne(
        { _id: existingUser._id },
        {
          $set: {
            isOnboarded: true,
            emailVerified: true,
            ...userAgreementFields(evidence),
          },
        },
      );
    } catch (error) {
      await releaseInvite(invite._id);
      throw error;
    }

    logger.info(
      { tenantId: invite.organizationId, userId },
      "Existing user joined tenant",
    );
    await recordAudit({
      tenantId: invite.organizationId.toString(),
      actorId: userId,
      actorRole: invite.role as TenantRole,
      action: "invite_accepted",
      targetType: "invitation",
      targetId: invite._id.toString(),
      summary: `Joined the team as ${invite.role}`,
      metadata: { role: invite.role },
    });
    await createNotification({
      tenantId: invite.organizationId,
      type: "member_joined",
      title: `${existingUser.name} joined your team`,
      message: `They accepted the invitation as ${invite.role}.`,
      href: "/team",
      dedupeKey: `member_joined:${invite._id.toString()}:${userId}`,
    });

    return {
      success: true,
      requiresLogin: false,
      alreadyMember: false,
      user: await toAcceptedUser(userId),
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

  const phoneInUse = await authUserModel.findOne({ phone }).select("_id").lean();
  if (phoneInUse) {
    return {
      success: false,
      status: 409,
      message:
        "An account with this phone number already exists. Log in with the invited email instead.",
    };
  }

  const evidence = agreementEvidenceFor(activeAgreement);
  if (!(await claimInvite(invite._id, evidence))) {
    return {
      success: false,
      status: 409,
      message: "This invitation has already been used.",
    };
  }

  let userId: string;
  let createdUserId: string | null = null;
  try {
    const created = await auth.api.signUpEmail({
      body: {
        name: name.trim(),
        email: invite.email,
        phone,
        password,
      },
    });
    createdUserId = created.user.id;
    userId = created.user.id;
    await upsertMember(
      invite.organizationId,
      userId,
      invite.role,
      invite.storeIds,
    );
    await authUserModel.updateOne(
      { _id: new Types.ObjectId(userId) },
      {
        $set: {
          emailVerified: true,
          isOnboarded: true,
          ...userAgreementFields(evidence),
        },
      },
    );
  } catch (error) {
    await releaseInvite(invite._id);
    // A failure after auth.api.signUpEmail succeeded must not leave a stray
    // account behind; match registration's compensating cleanup.
    if (createdUserId) {
      await authDb
        .collection("member")
        .deleteMany({ userId: { $in: idVariants(createdUserId) } });
      const userIdFilter = { $in: idVariants(createdUserId) };
      await authDb.collection("account").deleteMany({ userId: userIdFilter });
      await authDb.collection("session").deleteMany({ userId: userIdFilter });
      await authDb
        .collection("user")
        .deleteMany({ _id: new Types.ObjectId(createdUserId) });
    }
    logger.error({ err: error }, "Invited account creation failed");
    return {
      success: false,
      status: 409,
      message:
        "An account with this email or phone already exists. Try logging in instead.",
    };
  }

  logger.info(
    { tenantId: invite.organizationId, userId },
    "Invited user account created",
  );
  await recordAudit({
    tenantId: invite.organizationId.toString(),
    actorId: userId,
    actorRole: invite.role as TenantRole,
    action: "invite_accepted",
    targetType: "invitation",
    targetId: invite._id.toString(),
    summary: `Created an account and joined as ${invite.role}`,
    metadata: { role: invite.role },
  });
  await createNotification({
    tenantId: invite.organizationId,
    type: "member_joined",
    title: `${name.trim()} joined your team`,
    message: `They accepted the invitation as ${invite.role}.`,
    href: "/team",
    dedupeKey: `member_joined:${invite._id.toString()}:${userId}`,
  });

  // The invitation proves inbox control, so sign the new member in directly.
  const authResponse = await auth.api.signInEmail({
    body: { email: invite.email, password },
    asResponse: true,
  });

  return {
    success: true,
    requiresLogin: false,
    alreadyMember: false,
    user: await toAcceptedUser(userId),
    ...(authResponse.ok && { authResponse }),
  };
};
