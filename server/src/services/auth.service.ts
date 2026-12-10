import { Types } from "mongoose";
import { env } from "../config/keys.js";
import userModel from "../models/user.model.js";
import tenantModel from "../models/tenant.model.js";
import { UserRole } from "../types/auth.js";
import logger from "../config/logger.js";
import { AuthFormDataType, LoginFormDataType } from "../types/auth.js";
import type {
  TenantMembershipStatus,
  TenantRole,
} from "../types/tenant.js";
import {
  generateOTP,
  getOtpExpiry,
  generateResetToken,
  hashToken,
  getTokenExpiry,
} from "../libs/utils.js";
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  passwordNeedsRehash,
  verifyPassword,
} from "../libs/password.js";
import { destroyUserSessions } from "../libs/session.js";
import { EmailService } from "./email.service.js";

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
  | { success: true; user: sessionUser; message: string }
  | ServiceError;

type VerifyEmailResult =
  | { success: true; message: string; user: sessionUser }
  | ServiceError;

// Deliberately identical for every registration outcome so the response cannot
// be used to discover whether an email or phone number already has an account.
const GENERIC_REGISTER_MESSAGE =
  "If these details can be used for a new account, we've sent the next steps to the email on file. You can also log in if you already have an account.";

const GENERIC_OTP_MESSAGE =
  "If an account with this email needs verification, we've sent a code. Check your inbox.";

// Keep repeated registration/resend attempts from turning into an email bomb,
// while still returning the same generic response when the cooldown is active.
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;

// A verified account only needs one "you already have an account" notice per
// hour; otherwise repeated registrations flood the owner's inbox.
const ACCOUNT_NOTICE_COOLDOWN_MS = 60 * 60 * 1000;

const isOtpCoolingDown = (otpLastSentAt?: Date): boolean =>
  !!otpLastSentAt &&
  Date.now() - otpLastSentAt.getTime() < OTP_RESEND_COOLDOWN_MS;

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
        isSuspended?: boolean;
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

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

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
  const user = await userModel.findOne({ email });

  if (user && !user.emailVerified) {
    if (isOtpCoolingDown(user.otpLastSentAt)) return;

    const otp = generateOTP();
    user.otp = { code: otp, expiresAt: getOtpExpiry(), attempts: 0 };
    user.otpLastSentAt = new Date();
    await user.save();

    await EmailService.sendVerifyAccountEmail({
      user,
      otp,
      link: `${env.CLIENT_URL}/verify-account?email=${encodeURIComponent(user.email)}`,
    });
    return;
  }

  if (user) {
    if (
      user.accountNoticeSentAt &&
      Date.now() - user.accountNoticeSentAt.getTime() <
        ACCOUNT_NOTICE_COOLDOWN_MS
    ) {
      return;
    }
    user.accountNoticeSentAt = new Date();
    await user.save();
  }

  await EmailService.sendAccountExistsEmail({
    email: user?.email ?? email,
    name: user?.name ?? name,
  });
};

export const registerUserService = async (
  formData: AuthFormDataType,
): Promise<RegisterUserResult> => {
  const { email, password, name, phone } = formData;

  // Hash before the lookup so existing and new addresses take similar time.
  const hashedPassword = await hashPassword(password);

  const existingUser = await userModel
    .findOne({ $or: [{ email }, { phone }] })
    .select("_id email emailVerified")
    .lean();

  if (existingUser) {
    // Always write to the address already on file. If the conflict was the
    // phone number, the submitted email is not the account owner's, so mailing
    // it would leak that the phone is registered.
    await notifyExistingAccount({ email: existingUser.email, name });
    return { success: true, message: GENERIC_REGISTER_MESSAGE };
  }

  const otp = generateOTP();
  const otpExpiry = getOtpExpiry();
  const tenantId = new Types.ObjectId();

  let user;
  try {
    user = await userModel.create({
      email,
      name,
      phone,
      password: hashedPassword,
      otp: { code: otp, expiresAt: otpExpiry, attempts: 0 },
      otpLastSentAt: new Date(),
      tenantId,
      tenantRole: "owner",
      membershipStatus: "active",
    });
  } catch (error) {
    // A concurrent registration won the unique index race. Treat it exactly
    // like the pre-check above so the response stays generic.
    if (isDuplicateKeyError(error)) {
      const conflict = await userModel
        .findOne({ $or: [{ email }, { phone }] })
        .select("email")
        .lean();
      await notifyExistingAccount({ email: conflict?.email ?? email, name });
      return { success: true, message: GENERIC_REGISTER_MESSAGE };
    }
    throw error;
  }

  try {
    await tenantModel.create({
      _id: tenantId,
      owner: user._id,
      name: `${name}'s business`,
    });
  } catch (error) {
    await userModel.deleteOne({ _id: user._id });
    throw error;
  }

  const verificationLink = `${env.CLIENT_URL}/verify-account?email=${encodeURIComponent(user.email)}`;
  await EmailService.sendVerifyAccountEmail({
    user,
    otp,
    link: verificationLink,
  });
  logger.info({ userId: user._id, tenantId }, "New account registered");

  return { success: true, message: GENERIC_REGISTER_MESSAGE };
};

export const loginUserService = async (
  formData: LoginFormDataType,
): Promise<LoginUserResult> => {
  const identifier = formData.identifier.trim();
  const isPhone = /^\+\d{10,15}$/.test(identifier);
  const user = await userModel
    .findOne(isPhone ? { phone: identifier } : { email: identifier })
    .select("+password");

  const now = new Date();
  if (!user) {
    // Equalise timing with the "wrong password" branch.
    await verifyPassword(formData.password, DUMMY_PASSWORD_HASH);
    return {
      success: false,
      status: 401,
      message: "Invalid email, phone, or password",
    };
  }

  if (user.lockoutUntil && user.lockoutUntil > now) {
    // Do not disclose that the account exists or is locked.
    await verifyPassword(formData.password, DUMMY_PASSWORD_HASH);
    return {
      success: false,
      status: 401,
      message: "Invalid email, phone, or password",
    };
  }

  // An expired lockout starts a fresh attempt window. Without this, the first
  // wrong password after the wait would immediately lock the account again
  // because the old counter is still at the threshold.
  if (user.lockoutUntil) {
    user.failedLoginAttempts = 0;
    user.lockoutUntil = undefined;
  }

  const passwordMatches = await verifyPassword(
    formData.password,
    user.password,
  );
  if (!passwordMatches) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= 5) {
      user.lockoutUntil = new Date(now.getTime() + 30 * 60 * 1000);
    } else {
      user.lockoutUntil = undefined;
    }
    await user.save();

    return {
      success: false,
      status: 401,
      message: "Invalid email, phone, or password",
    };
  }

  if (user.isSuspended) {
    // Only someone with the correct password learns the account is suspended.
    return {
      success: false,
      status: 403,
      message: "This account cannot sign in. Please contact support.",
    };
  }

  // Transparently upgrade old hashes (cost 10) to the current work factor.
  if (passwordNeedsRehash(user.password)) {
    user.password = await hashPassword(formData.password);
  }

  user.failedLoginAttempts = 0;
  user.lockoutUntil = undefined;
  user.lastLoginAt = now;
  await user.save();

  logger.info({ userId: user._id }, "User logged in");
  return {
    success: true,
    user: {
      _id: user._id.toString(),
      role: user.role,
      email: user.email,
      emailVerified: user.emailVerified,
      isOnboarded: user.isOnboarded ?? false,
      tenantId: user.tenantId.toString(),
      tenantRole: user.tenantRole,
      membershipStatus: user.membershipStatus,
    },
    message: "User logged in successfully",
  };
};

export const verifyEmailService = async (
  email: string,
  otp: string,
): Promise<VerifyEmailResult> => {
  const user = await userModel.findOne({ email: email.trim() });
  const invalidCode = {
    success: false as const,
    status: 400,
    message: "Invalid or expired verification code.",
  };

  if (!user || user.emailVerified) {
    return invalidCode;
  }

  if (!user.otp?.code || !user.otp?.expiresAt) {
    return invalidCode;
  }

  if (user.otp.expiresAt < new Date() || user.otp.attempts >= 5) {
    return invalidCode;
  }

  if (user.otp.code !== otp.trim()) {
    user.otp.attempts += 1;
    await user.save();
    return invalidCode;
  }

  user.emailVerified = true;
  user.otp = undefined;
  user.otpLastSentAt = undefined;
  await user.save();

  logger.info({ userId: user._id }, "Email verified");
  return {
    success: true,
    message: "Email verified successfully.",
    user: {
      _id: user._id.toString(),
      role: user.role,
      email: user.email,
      emailVerified: true,
      isOnboarded: user.isOnboarded ?? false,
      tenantId: user.tenantId.toString(),
      tenantRole: user.tenantRole,
      membershipStatus: user.membershipStatus,
    },
  };
};

export const resendOtpService = async (
  email: string,
): Promise<ResendOtpResult> => {
  const user = await userModel.findOne({ email: email.trim() });

  // Never reveal whether the address exists or is already verified.
  if (!user || user.emailVerified) {
    return { success: true, message: GENERIC_OTP_MESSAGE };
  }

  if (isOtpCoolingDown(user.otpLastSentAt)) {
    return { success: true, message: GENERIC_OTP_MESSAGE };
  }

  const otp = generateOTP();
  const otpExpiry = getOtpExpiry();
  user.otp = { code: otp, expiresAt: otpExpiry, attempts: 0 };
  user.otpLastSentAt = new Date();
  await user.save();

  const verificationLink = `${env.CLIENT_URL}/verify-account?email=${encodeURIComponent(user.email)}`;
  await EmailService.sendVerifyAccountEmail({
    user,
    otp,
    link: verificationLink,
  });

  return { success: true, message: GENERIC_OTP_MESSAGE };
};

export const forgotPasswordService = async (
  email: string,
): Promise<ForgotPasswordResult> => {
  const user = await userModel.findOne({ email: email.trim() });

  if (!user) {
    return {
      success: true,
      message:
        "If an account with this email exists, a password reset link has been sent.",
    };
  }

  const resetToken = generateResetToken();
  const hashedToken = hashToken(resetToken);
  user.resetPasswordToken = hashedToken;
  user.resetPasswordExpiresAt = getTokenExpiry(15);
  await user.save();

  const resetLink = `${env.CLIENT_URL}/reset-password?token=${resetToken}`;
  await EmailService.sendPasswordResetEmail({ user, resetLink });

  return {
    success: true,
    message:
      "If an account with this email exists, a password reset link has been sent.",
  };
};

export const resetPasswordService = async (
  token: string,
  password: string,
): Promise<ResetPasswordResult> => {
  if (!token || !token.trim()) {
    return {
      success: false,
      status: 400,
      message: "No token provided.",
    };
  }

  const hashedToken = hashToken(token.trim());
  const user = await userModel
    .findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpiresAt: { $gt: new Date() },
    })
    .select("+password");

  if (!user) {
    return {
      success: false,
      status: 400,
      message: "Invalid account or expired reset token.",
    };
  }

  user.password = await hashPassword(password);
  user.resetPasswordToken = undefined;
  user.resetPasswordExpiresAt = undefined;
  user.failedLoginAttempts = 0;
  user.lockoutUntil = undefined;
  user.passwordChangedAt = new Date();
  await user.save();

  // A reset must end every existing session, including one an attacker may
  // already hold. The current request is unauthenticated, so this is safe.
  await destroyUserSessions(user._id.toString());

  logger.info({ userId: user._id }, "Password reset successful");
  return {
    success: true,
    message:
      "Password reset successful. You can now log in with your new password.",
  };
};

export const getUserService = async (
  userId: string,
): Promise<GetUserResult> => {
  const user = await userModel.findById(userId).lean();

  if (!user) {
    return {
      success: false,
      status: 404,
      message: "User not found",
    };
  }

  const tenant = await tenantModel.findById(user.tenantId).select("name").lean();

  return {
    success: true,
    user: {
      _id: user._id.toString(),
      name: user.name,
      phone: user.phone,
      email: user.email,
      emailVerified: user.emailVerified,
      role: user.role,
      isOnboarded: user.isOnboarded ?? false,
      tenantId: user.tenantId?.toString() ?? "",
      tenantRole: user.tenantRole,
      membershipStatus: user.membershipStatus,
      tenantName: tenant?.name,
      isSuspended: user.isSuspended,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  };
};

export const listUsersService = async (): Promise<ListUsersResult> => {
  const users = await userModel
    .find({})
    .sort({ createdAt: -1 })
    .select("-password")
    .lean();

  return {
    success: true,
    users: users.map((user) => ({
      _id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      emailVerified: user.emailVerified,
      role: user.role,
      tenantId: user.tenantId.toString(),
      tenantRole: user.tenantRole,
      membershipStatus: user.membershipStatus,
      isSuspended: user.isSuspended,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    })),
  };
};
