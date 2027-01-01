import { Types } from "mongoose";
import { env } from "../config/keys.js";
import { auth, authDb } from "../config/auth.js";
import authUserModel from "../models/auth-user.model.js";
import memberModel from "../models/member.model.js";
import storeModel from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import { isStaffRole, UserRole } from "../types/auth.js";
import logger from "../config/logger.js";
import { AuthFormDataType, LoginFormDataType } from "../types/auth.js";
import type {
  TenantMembershipStatus,
  TenantRole,
} from "../types/tenant.js";
import { EmailService } from "./email.service.js";
import { destroyUserSessions } from "../libs/session.js";
import { idVariants } from "../libs/object-id.js";
import { businessSlug } from "../libs/slug.js";
import { getSignInBlock } from "./account-access.service.js";
import {
  ADMIN_ACCESS_DENIED_MESSAGE,
  BLOCKED_SIGN_IN_MESSAGE,
} from "../libs/auth-messages.js";
import { DUMMY_PASSWORD_HASH, verifyPassword } from "../libs/password.js";
import {
  acceptsActiveVersion,
  BETA_AGREEMENT_REQUIRED_MESSAGE,
  resolveBetaAgreement,
  type ActiveBetaAgreement,
} from "../libs/beta-agreement.js";

type sessionUser = {
  _id: string;
  role: UserRole;
  email: string;
  emailVerified: boolean;
  isOnboarded: boolean;
  tenantId: string;
  tenantRole: TenantRole;
  membershipStatus: TenantMembershipStatus;
};

type ServiceError = { success: false; status: number; message: string };

type RegisterUserResult = { success: true; message: string } | ServiceError;

type LoginUserResult =
  | {
      success: true;
      twoFactorRequired?: boolean;
      twoFactorMethods?: string[];
      user?: sessionUser;
      message: string;
      authResponse: globalThis.Response;
    }
  | ServiceError;

type VerifyEmailResult =
  | {
      success: true;
      message: string;
      user: sessionUser;
      authResponse: globalThis.Response;
    }
  | ServiceError;

// Deliberately identical for every registration outcome so the response cannot
// be used to discover whether an email or phone number already has an account.
const GENERIC_REGISTER_MESSAGE =
  "If these details can be used for a new account, we've sent the next steps to the email on file. You can also log in if you already have an account.";

const GENERIC_OTP_MESSAGE =
  "If an account with this email needs verification, we've sent a code. Check your inbox.";

const GENERIC_LOGIN_ERROR = "Invalid email, phone, or password";

type ResendOtpResult = { success: true; message: string } | ServiceError;

type ForgotPasswordResult = { success: true; message: string } | ServiceError;

type ResetPasswordResult = { success: true; message: string } | ServiceError;

type GetUserResult =
  | {
      success: true;
      user: {
        _id: string;
        name: string;
        phone: string;
        email: string;
        emailVerified: boolean;
        role: UserRole;
        isOnboarded: boolean;
        tenantId: string;
        tenantRole: TenantRole;
        membershipStatus: TenantMembershipStatus;
        tenantName?: string;
        /**
         * Locations the signed-in member may access: `null` means every
         * location (the owner); an array is the assigned set.
         */
        storeIds: string[] | null;
        isSuspended?: boolean;
        twoFactorEnabled?: boolean;
        lastLoginAt?: Date;
        createdAt?: Date;
        updatedAt?: Date;
      };
    }
  | ServiceError;

type ListUsersResult =
  | {
      success: true;
      users: Array<{
        _id: string;
        email: string;
        emailVerified: boolean;
        role: UserRole;
        name: string;
        phone: string;
        tenantId: string;
        tenantRole: TenantRole;
        membershipStatus: TenantMembershipStatus;
        isSuspended?: boolean;
        lastLoginAt?: Date;
        createdAt?: Date;
        updatedAt?: Date;
      }>;
    }
  | ServiceError;

const toSessionUser = async (userId: string): Promise<sessionUser | null> => {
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
    membershipStatus:
      member?.status === "removed" ? "removed" : "active",
  };
};

/**
 * Send the right email for an address that already exists, without changing
 * the API response. A verified account gets a "you already have an account"
 * message; an unverified account gets a fresh verification code.
 */
const notifyExistingAccount = async ({
  email,
  name,
}: {
  email: string;
  name?: string;
}): Promise<void> => {
  const user = await authUserModel.findOne({ email: email.toLowerCase() });

  if (user && !user.emailVerified) {
    await auth.api.sendVerificationOTP({
      body: { email: user.email, type: "email-verification" },
    });
    return;
  }

  await EmailService.sendAccountExistsEmail({ email, name });
};

export const registerUserService = async (
  formData: AuthFormDataType,
  activeAgreement: ActiveBetaAgreement = resolveBetaAgreement(
    env.BETA_AGREEMENT_VERSION,
  ),
): Promise<RegisterUserResult> => {
  const { password, name, phone } = formData;
  const email = formData.email.trim().toLowerCase();

  // Validate before account lookup so a missing/wrong agreement version can
  // never create anything or reveal whether the email already exists.
  if (
    activeAgreement.enabled &&
    !acceptsActiveVersion(activeAgreement, formData.betaAgreementVersion)
  ) {
    return {
      success: false,
      status: 400,
      message: BETA_AGREEMENT_REQUIRED_MESSAGE,
    };
  }

  const existingUser = await authUserModel
    .findOne({ $or: [{ email }, { phone }] })
    .select("email emailVerified")
    .lean();

  if (existingUser) {
    // Always write to the address already on file. If the conflict was the
    // phone number, the submitted email is not the account owner's, so mailing
    // it would leak that the phone is registered.
    await notifyExistingAccount({ email: existingUser.email, name });
    return { success: true, message: GENERIC_REGISTER_MESSAGE };
  }

  const businessName = `${name}'s business`;
  let createdUserId: string | null = null;
  let createdOrgId: string | null = null;
  try {
    const created = await auth.api.signUpEmail({
      body: { email, name, phone, password },
    });
    createdUserId = created.user.id;

    if (activeAgreement.enabled) {
      await authUserModel.updateOne(
        { _id: new Types.ObjectId(created.user.id) },
        {
          $set: {
            betaAgreementVersion: activeAgreement.version,
            betaAgreementAcceptedAt: new Date(),
          },
        },
      );
    }

    // Created directly instead of through createOrganization: the server-side
    // `userId` path stores member ids as ObjectIds, while session flows store
    // strings. One shape everywhere avoids "member not found" for new owners.
    const organizationId = new Types.ObjectId();
    createdOrgId = organizationId.toString();
    await authDb.collection("organization").insertOne({
      _id: organizationId,
      name: businessName,
      slug: businessSlug(businessName, organizationId.toString()),
      createdAt: new Date(),
    });
    await authDb.collection("member").insertOne({
      _id: new Types.ObjectId(),
      organizationId,
      // Reference fields are ObjectIds on disk, like Better Auth's adapter
      // writes them; a string here breaks every member lookup.
      userId: new Types.ObjectId(created.user.id),
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });

    await tenantModel.create({
      _id: organizationId,
      owner: new Types.ObjectId(created.user.id),
      name: businessName,
    });

    await auth.api.sendVerificationOTP({
      body: { email, type: "email-verification" },
    });
  } catch (error) {
    // Never leave a half-created account behind, and never reveal why.
    logger.error({ err: error }, "Registration failed");
    if (createdOrgId) {
      // Raw driver writes and reads `organizationId` as an ObjectId, so match
      // both shapes: a string filter here silently deletes nothing.
      await authDb
        .collection("member")
        .deleteMany({ organizationId: { $in: idVariants(createdOrgId) } });
      await authDb
        .collection("organization")
        .deleteMany({ _id: new Types.ObjectId(createdOrgId) });
    }
    if (createdUserId) {
      const userIdFilter = { $in: idVariants(createdUserId) };
      await authDb.collection("account").deleteMany({ userId: userIdFilter });
      await authDb.collection("session").deleteMany({ userId: userIdFilter });
      await authDb
        .collection("member")
        .deleteMany({ userId: userIdFilter });
      await authDb
        .collection("user")
        .deleteMany({ _id: new Types.ObjectId(createdUserId) });
    }
    if (error instanceof Error && /already exists/i.test(error.message)) {
      await notifyExistingAccount({ email, name });
      return { success: true, message: GENERIC_REGISTER_MESSAGE };
    }
    throw error;
  }

  logger.info({ userId: createdUserId }, "New account registered");
  return { success: true, message: GENERIC_REGISTER_MESSAGE };
};

/**
 * Checks a password against Better Auth's credential row without creating a
 * session. Used only to decide whether an ineligible admin-portal attempt is
 * told why it was refused; either way no session is minted.
 */
const verifyCredentialPassword = async (
  userId: string,
  password: string,
): Promise<boolean> => {
  const account = await authDb.collection("account").findOne({
    userId: { $in: idVariants(userId) },
    providerId: "credential",
  });
  const hash =
    typeof account?.password === "string" ? account.password : null;
  if (!hash) {
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return false;
  }
  return verifyPassword(password, hash);
};

export const loginUserService = async (
  formData: LoginFormDataType,
  headers: Headers,
): Promise<LoginUserResult> => {
  const identifier = formData.identifier.trim();
  const user = identifier.includes("@")
    ? await authUserModel.findOne({ email: identifier.toLowerCase() }).lean()
    : await authUserModel.findOne({ phone: identifier }).lean();

  // The admin portal marks its login requests. Reject every non-staff account
  // (and staff accounts that still carry a member row) before Better Auth can
  // create a session or even return a pending 2FA challenge. A wrong password
  // stays a generic 401; only the account's own correct password earns the
  // explicit "not an admin" refusal, so account existence is not revealed.
  if (formData.portal === "admin") {
    const eligibleStaff =
      Boolean(user) &&
      isStaffRole(user?.role) &&
      !(await memberModel.exists({ userId: user?._id }));
    if (!eligibleStaff) {
      if (!user) {
        // Spend comparable bcrypt work for an unknown identifier.
        await verifyPassword(formData.password, DUMMY_PASSWORD_HASH);
        return { success: false, status: 401, message: GENERIC_LOGIN_ERROR };
      }
      const passwordMatches = await verifyCredentialPassword(
        user._id.toString(),
        formData.password,
      );
      if (!passwordMatches) {
        return { success: false, status: 401, message: GENERIC_LOGIN_ERROR };
      }
      logger.warn(
        { userId: user._id },
        "Denied non-staff admin portal login",
      );
      return {
        success: false,
        status: 403,
        message: ADMIN_ACCESS_DENIED_MESSAGE,
      };
    }
  }

  // Unknown accounts still pay for one hash so timing doesn't reveal them.
  const email = user?.email ?? "missing-account@example.invalid";
  const authResponse = await auth.api.signInEmail({
    body: { email, password: formData.password },
    headers,
    asResponse: true,
  });

  if (!user || !authResponse.ok) {
    if (
      user &&
      authResponse.status === 403 &&
      (await getSignInBlock(user._id.toString())).blocked
    ) {
      await destroyUserSessions(user._id.toString());
      return { success: false, status: 403, message: BLOCKED_SIGN_IN_MESSAGE };
    }
    return { success: false, status: 401, message: GENERIC_LOGIN_ERROR };
  }

  const signInBody = (await authResponse
    .clone()
    .json()
    .catch(() => ({}))) as {
    twoFactorRedirect?: boolean;
    twoFactorMethods?: string[];
  };
  if (signInBody.twoFactorRedirect) {
    // Preflight the block before handing back a pending-2FA challenge: a
    // suspended user must never receive the challenge cookie.
    if ((await getSignInBlock(user._id.toString())).blocked) {
      await destroyUserSessions(user._id.toString());
      return { success: false, status: 403, message: BLOCKED_SIGN_IN_MESSAGE };
    }
    // Password was right but a second factor is needed; the pending cookie
    // was forwarded, and no app session exists yet.
    return {
      success: true,
      twoFactorRequired: true,
      twoFactorMethods: signInBody.twoFactorMethods ?? ["totp"],
      message: "Enter your second-factor code.",
      authResponse,
    };
  }

  if ((await getSignInBlock(user._id.toString())).blocked) {
    // Only someone with the correct password learns the account is blocked.
    await destroyUserSessions(user._id.toString());
    return { success: false, status: 403, message: BLOCKED_SIGN_IN_MESSAGE };
  }

  await authUserModel.updateOne(
    { _id: user._id },
    { $set: { lastLoginAt: new Date() } },
  );
  const sessionUser = await toSessionUser(user._id.toString());
  if (!sessionUser) {
    return { success: false, status: 401, message: GENERIC_LOGIN_ERROR };
  }

  logger.info({ userId: user._id }, "User logged in");
  return {
    success: true,
    user: sessionUser,
    message: "Logged in successfully",
    authResponse,
  };
};export const verifyEmailService = async (
  email: string,
  otp: string,
  headers: Headers,
): Promise<VerifyEmailResult> => {
  const authResponse = await auth.api.verifyEmailOTP({
    body: { email: email.trim().toLowerCase(), otp },
    headers,
    asResponse: true,
  });

  if (!authResponse.ok) {
    return {
      success: false,
      status: 400,
      message: "That code is wrong or has expired. Request a new one.",
    };
  }

  const data = (await authResponse.json()) as { user?: { id: string } };
  const sessionUser = data.user
    ? await toSessionUser(data.user.id)
    : null;
  if (!sessionUser) {
    return { success: false, status: 400, message: "Account not found." };
  }

  return {
    success: true,
    message: "Email verified successfully",
    user: sessionUser,
    authResponse,
  };
};

export const resendOtpService = async (
  email: string,
): Promise<ResendOtpResult> => {
  // Never reveal whether the address exists or is already verified.
  try {
    const user = await authUserModel
      .findOne({ email: email.trim().toLowerCase() })
      .select("email emailVerified")
      .lean();
    if (user && !user.emailVerified) {
      await auth.api.sendVerificationOTP({
        body: { email: user.email, type: "email-verification" },
      });
    }
  } catch (error) {
    logger.warn({ err: error }, "Resend OTP failed");
  }

  return { success: true, message: GENERIC_OTP_MESSAGE };
};

export const forgotPasswordService = async (
  email: string,
  portal?: "admin",
): Promise<ForgotPasswordResult> => {
  const normalizedEmail = email.trim().toLowerCase();
  const genericSuccess: ForgotPasswordResult = {
    success: true,
    message: "If that email has an account, a reset link is on its way.",
  };

  try {
    if (portal === "admin") {
      // Admin recovery must never trigger trader reset mail. Only an eligible
      // staff account (staff role and no membership row) gets a link; others
      // receive the same generic response.
      const user = await authUserModel
        .findOne({ email: normalizedEmail })
        .select("_id role")
        .lean();
      const eligibleStaff =
        user && isStaffRole(user.role)
          ? !(await memberModel.exists({ userId: user._id }))
          : false;
      if (!eligibleStaff) return genericSuccess;
    }

    await auth.api.requestPasswordReset({
      body: {
        email: normalizedEmail,
        redirectTo: `${env.CLIENT_URL}/reset-password`,
      },
    });
  } catch (error) {
    // Same response either way; only the log knows.
    logger.warn({ err: error }, "Password reset request failed");
  }

  return genericSuccess;
};

export const resetPasswordService = async (
  token: string,
  password: string,
): Promise<ResetPasswordResult> => {
  if (!token.trim()) {
    return { success: false, status: 400, message: "Invalid reset link." };
  }

  try {
    await auth.api.resetPassword({
      body: { newPassword: password, token: token.trim() },
    });
  } catch (error) {
    logger.warn({ err: error }, "Password reset failed");
    return {
      success: false,
      status: 400,
      message: "That reset link is invalid or has expired. Request a new one.",
    };
  }

  return { success: true, message: "Password updated successfully." };
};

export const getUserService = async (
  userId: string,
): Promise<GetUserResult> => {
  const user = await authUserModel.findById(userId).lean();
  if (!user) {
    return { success: false, status: 404, message: "User not found" };
  }

  const member = await memberModel.findOne({ userId }).lean();
  const tenant = member
    ? await tenantModel.findById(member.organizationId).select("name").lean()
    : null;

  // Same scope resolution as `requireTenant`: the client uses this only to
  // hide controls the server would refuse.
  let storeIds: string[] | null = null;
  if (member && member.role !== "owner") {
    if (Array.isArray(member.storeIds)) {
      storeIds = member.storeIds.map((id) => id.toString());
    } else {
      const stores = await storeModel
        .find({
          tenantId: member.organizationId,
          archivedAt: { $exists: false },
        })
        .select("_id")
        .lean();
      storeIds = stores.map((store) => store._id.toString());
    }
  }

  return {
    success: true,
    user: {
      _id: user._id.toString(),
      name: user.name,
      phone: user.phone ?? "",
      email: user.email,
      emailVerified: user.emailVerified,
      role: (user.role as UserRole) ?? "user",
      isOnboarded: user.isOnboarded ?? false,
      tenantId: member?.organizationId?.toString() ?? "",
      tenantRole: member?.role ?? "staff",
      membershipStatus: member?.status === "removed" ? "removed" : "active",
      tenantName: tenant?.name,
      storeIds,
      isSuspended: user.isSuspended,
      twoFactorEnabled: user.twoFactorEnabled ?? false,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  };
};

export const listUsersService = async (): Promise<ListUsersResult> => {
  const [users, members] = await Promise.all([
    authUserModel.find({}).sort({ createdAt: -1 }).lean(),
    memberModel.find({}).lean(),
  ]);
  const memberByUser = new Map(
    members.map((member) => [member.userId.toString(), member]),
  );

  return {
    success: true,
    users: users.map((user) => {
      const member = memberByUser.get(user._id.toString());
      return {
        _id: user._id.toString(),
        name: user.name,
        email: user.email,
        phone: user.phone ?? "",
        emailVerified: user.emailVerified,
        role: (user.role as UserRole) ?? "user",
        tenantId: member?.organizationId?.toString() ?? "",
        tenantRole: member?.role ?? "staff",
        membershipStatus: member?.status === "removed" ? "removed" : "active",
        isSuspended: user.isSuspended,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      };
    }),
  };
};

// ---------------------------------------------------------------- profile

export const updateUserProfileService = async ({
  userId,
  name,
  phone,
}: {
  userId: string;
  name?: string;
  phone?: string;
}): Promise<
  | { success: true; user: { name: string; phone?: string } }
  | ServiceError
> => {
  if (phone) {
    const taken = await authUserModel
      .findOne({ phone, _id: { $ne: new Types.ObjectId(userId) } })
      .select("_id")
      .lean();
    if (taken) {
      return {
        success: false,
        status: 409,
        message: "That phone number already belongs to another account.",
      };
    }
  }

  const update: Record<string, unknown> = {};
  if (name !== undefined) update.name = name;
  if (phone !== undefined) update.phone = phone;
  await authUserModel.updateOne({ _id: userId }, { $set: update });

  const user = await authUserModel
    .findById(userId)
    .select("name phone")
    .lean();
  return {
    success: true,
    user: { name: user?.name ?? "", phone: user?.phone },
  };
};

// ---------------------------------------------------------------- sessions

export type ActiveSession = {
  id: string;
  current: boolean;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt: Date;
  expiresAt: Date;
};

/** Lists the caller's sessions without exposing their tokens. */
export const listUserSessionsService = async (
  headers: Headers,
): Promise<{ success: true; sessions: ActiveSession[] } | ServiceError> => {
  const current = await auth.api.getSession({ headers });
  if (!current) {
    return { success: false, status: 401, message: "Access denied." };
  }
  const sessions = await auth.api.listSessions({ headers });
  return {
    success: true,
    sessions: sessions
      .filter((item) => item.expiresAt > new Date())
      .map((item) => ({
        id: item.id,
        current: item.token === current.session.token,
        userAgent: item.userAgent,
        ipAddress: item.ipAddress,
        createdAt: item.createdAt,
        expiresAt: item.expiresAt,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current) || b.createdAt.getTime() - a.createdAt.getTime()),
  };
};

/**
 * Revokes one session by its id. Better Auth's revoke endpoint wants the
 * token, so the token is resolved here and never leaves the server.
 */
export const revokeUserSessionService = async ({
  headers,
  sessionId,
}: {
  headers: Headers;
  sessionId: string;
}): Promise<{ success: true; message: string } | ServiceError> => {
  const sessions = await auth.api.listSessions({ headers });
  const target = sessions.find((item) => item.id === sessionId);
  if (!target) {
    return { success: false, status: 404, message: "Session not found." };
  }
  await auth.api.revokeSession({ headers, body: { token: target.token } });
  return { success: true, message: "Session signed out." };
};

export const revokeOtherSessionsService = async (
  headers: Headers,
): Promise<{ success: true; message: string } | ServiceError> => {
  await auth.api.revokeOtherSessions({ headers });
  return { success: true, message: "Other devices signed out." };
};

// ---------------------------------------------------------------- 2FA

export const enableTwoFactorService = async ({
  headers,
  password,
}: {
  headers: Headers;
  password: string;
}): Promise<
  | { success: true; totpURI: string; backupCodes: string[] }
  | ServiceError
> => {
  try {
    const result = await auth.api.enableTwoFactor({
      headers,
      body: { password },
    });
    if (result.method !== "totp") {
      return {
        success: false,
        status: 400,
        message: "Authenticator setup is not available for this account.",
      };
    }
    return {
      success: true,
      totpURI: result.totpURI,
      backupCodes: result.backupCodes,
    };
  } catch {
    return {
      success: false,
      status: 401,
      message: "That password is incorrect.",
    };
  }
};

export const confirmTwoFactorService = async ({
  headers,
  code,
}: {
  headers: Headers;
  code: string;
}): Promise<
  { success: true; message: string; authResponse: globalThis.Response } | ServiceError
> => {
  try {
    // Confirming replaces the current session, so its cookie must be
      // forwarded or the browser is left holding a deleted session.
    const authResponse = await auth.api.verifyTOTP({
      headers,
      body: { code },
      asResponse: true,
    });
    if (!authResponse.ok) throw new Error("invalid code");
    return {
      success: true,
      message: "Two-factor authentication is on.",
      authResponse,
    };
  } catch {
    return {
      success: false,
      status: 400,
      message: "That code is wrong. Check your authenticator and try again.",
    };
  }
};

export const disableTwoFactorService = async ({
  headers,
  password,
}: {
  headers: Headers;
  password: string;
}): Promise<{ success: true; message: string } | ServiceError> => {
  try {
    await auth.api.disableTwoFactor({ headers, body: { password } });
    return { success: true, message: "Two-factor authentication is off." };
  } catch {
    return {
      success: false,
      status: 401,
      message: "That password is incorrect.",
    };
  }
};

type AuthFailureBody = { message?: string; code?: string };

const isBlockedAuthResponse = async (
  authResponse: globalThis.Response,
): Promise<boolean> => {
  if (authResponse.status !== 403) return false;
  const body = (await authResponse
    .clone()
    .json()
    .catch(() => ({}))) as AuthFailureBody;
  return (
    body.message === BLOCKED_SIGN_IN_MESSAGE ||
    body.code === "BANNED_USER" ||
    body.code === "FORBIDDEN"
  );
};

const signedInUserIdFromResponse = async (
  authResponse: globalThis.Response,
): Promise<string | null> => {
  const body = (await authResponse
    .clone()
    .json()
    .catch(() => ({}))) as { user?: { id?: unknown } };
  const id = body.user?.id;
  return typeof id === "string" ? id : null;
};

/** Second step of a 2FA login, using the pending cookie from sign-in. */
export const verifyLoginTwoFactorService = async ({
  headers,
  code,
  method = "totp",
}: {
  headers: Headers;
  code: string;
  method?: "totp" | "otp";
}): Promise<
  { success: true; message: string; authResponse: globalThis.Response } | ServiceError
> => {
  const authResponse =
    method === "otp"
      ? await auth.api.verifyTwoFactorOTP({
          headers,
          body: { code },
          asResponse: true,
        })
      : await auth.api.verifyTOTP({ headers, body: { code }, asResponse: true });
  if (!authResponse.ok) {
    if (await isBlockedAuthResponse(authResponse)) {
      return { success: false, status: 403, message: BLOCKED_SIGN_IN_MESSAGE };
    }
    return { success: false, status: 400, message: "That code is wrong or expired." };
  }
  const userId = await signedInUserIdFromResponse(authResponse);
  if (userId && (await getSignInBlock(userId)).blocked) {
    await destroyUserSessions(userId);
    return { success: false, status: 403, message: BLOCKED_SIGN_IN_MESSAGE };
  }
  return {
    success: true,
    message: "Signed in.",
    authResponse,
  };
};

export const enableEmailTwoFactorService = async ({
  headers,
  password,
}: {
  headers: Headers;
  password: string;
}): Promise<{ success: true; message: string } | ServiceError> => {
  try {
    await auth.api.enableTwoFactor({
      headers,
      body: { password, method: "otp" },
    });
    return { success: true, message: "Email codes are on." };
  } catch {
    return { success: false, status: 401, message: "That password is incorrect." };
  }
};

/** Sends the emailed code during a pending 2FA login. */
export const sendTwoFactorOtpService = async (
  headers: Headers,
): Promise<{ success: true; message: string } | ServiceError> => {
  // Only a pending 2FA login may request a code; a signed-in session has no
  // reason to and would just get a pointless email.
  const session = await auth.api.getSession({ headers });
  if (session) {
    return {
      success: false,
      status: 400,
      message: "You are already signed in.",
    };
  }
  try {
    await auth.api.sendTwoFactorOTP({ headers });
    return { success: true, message: "Code sent to your email." };
  } catch {
    return {
      success: false,
      status: 400,
      message: "Could not send a code. Sign in again and retry.",
    };
  }
};

/** Second step of a 2FA login using a one-time backup code. */
export const verifyLoginBackupService = async ({
  headers,
  code,
}: {
  headers: Headers;
  code: string;
}): Promise<
  { success: true; message: string; authResponse: globalThis.Response } | ServiceError
> => {
  const authResponse = await auth.api.verifyBackupCode({
    headers,
    body: { code },
    asResponse: true,
  });
  if (!authResponse.ok) {
    if (await isBlockedAuthResponse(authResponse)) {
      return { success: false, status: 403, message: BLOCKED_SIGN_IN_MESSAGE };
    }
    return { success: false, status: 400, message: "That backup code is wrong or used." };
  }
  const userId = await signedInUserIdFromResponse(authResponse);
  if (userId && (await getSignInBlock(userId)).blocked) {
    await destroyUserSessions(userId);
    return { success: false, status: 403, message: BLOCKED_SIGN_IN_MESSAGE };
  }
  return { success: true, message: "Signed in.", authResponse };
};
