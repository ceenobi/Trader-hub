import type { Request, Response } from "express";
import type {} from "../types/express.js";
import { fromNodeHeaders } from "better-auth/node";
import {
  forgotPasswordService,
  getUserService,
  listUsersService,
  loginUserService,
  registerUserService,
  resendOtpService,
  resetPasswordService,
  verifyEmailService,
  updateUserProfileService,
  listUserSessionsService,
  revokeUserSessionService,
  revokeOtherSessionsService,
  enableTwoFactorService,
  confirmTwoFactorService,
  disableTwoFactorService,
  verifyLoginTwoFactorService,
  enableEmailTwoFactorService,
  sendTwoFactorOtpService,
  verifyLoginBackupService,
} from "../services/auth.service.js";
import {
  deleteAccountService,
  exportAccountService,
} from "../services/account.service.js";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import { forwardAuthCookies } from "../libs/session.js";
import { recordRequestAudit } from "../services/audit.service.js";
import { auth } from "../config/auth.js";
import { env } from "../config/keys.js";
import type { AuthResponse } from "../types/auth.js";
import { betaAgreementEnabled } from "../libs/beta-agreement.js";
import { googleProviderEnabled } from "../libs/auth-providers.js";

export const getAuthProvidersController = tryCatchFn(
  async (_req: Request, res: Response) => {
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Auth providers retrieved.",
      body: {
        google: googleProviderEnabled({
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          betaAgreementEnabled: betaAgreementEnabled(
            env.BETA_AGREEMENT_VERSION,
          ),
        }),
      },
    });
  },
);

export const registerUserController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await registerUserService(req.body);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    // Intentionally no session and an identical body for new and existing
    // accounts, so the response cannot be used for account enumeration.
    return sendSuccessResponse(res, 201, {
      success: true,
      message: result.message,
      body: { message: "Check your email to continue." },
    });
  },
);

export const loginUserController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await loginUserService(
      req.body,
      fromNodeHeaders(req.headers),
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    forwardAuthCookies(res, result.authResponse);

    if (result.twoFactorRequired || !result.user) {
      return sendSuccessResponse<AuthResponse["body"]>(res, 200, {
        success: true,
        message: result.message,
        body: {
          twoFactorRequired: true,
          ...(result.twoFactorMethods && {
            twoFactorMethods: result.twoFactorMethods,
          }),
        },
      });
    }

    return sendSuccessResponse<AuthResponse["body"]>(res, 200, {
      success: true,
      message: result.message,
      body: {
        user: {
          email: result.user.email,
          emailVerified: result.user.emailVerified,
          isOnboarded: result.user.isOnboarded,
          tenantId: result.user.tenantId,
          tenantRole: result.user.tenantRole,
          membershipStatus: result.user.membershipStatus,
        },
      },
    });
  },
);

export const verifyEmailController = tryCatchFn(
  async (req: Request, res: Response) => {
    const email = String(req.query.email ?? "").trim();
    const otp = String(req.body.otp ?? "").trim();

    const result = await verifyEmailService(
      email,
      otp,
      fromNodeHeaders(req.headers),
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    // Verifying the code proves control of the inbox, so Better Auth signs the
    // user in and the cookie is forwarded here.
    forwardAuthCookies(res, result.authResponse);

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { message: "You can now continue." },
    });
  },
);

export const resendOtpController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await resendOtpService(req.body.email);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { message: "Check your email for the verification code." },
    });
  },
);

export const forgotPasswordController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await forgotPasswordService(req.body.email, req.body.portal);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { message: "Check your email for the reset link." },
    });
  },
);

export const resetPasswordController = tryCatchFn(
  async (req: Request, res: Response) => {
    const token = String(req.query.token ?? "");
    const result = await resetPasswordService(token, req.body.password);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { message: "Password updated." },
    });
  },
);

export const getUserController = tryCatchFn(
  async (req: Request, res: Response) => {
    const userId = req.session.userId;
    const result = await getUserService(userId ?? "");

    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "User found",
      body: result.user,
    });
  },
);

export const listUsersController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await listUsersService();

    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    // Reading every trader's account is exactly what an audit trail is for.
    await recordRequestAudit(req, {
      action: "admin_users_listed",
      targetType: "user",
      summary: "Listed every user account",
      metadata: { count: result.users.length },
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Users fetched successfully",
      body: result.users,
    });
  },
);

export const exportAccountController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await exportAccountService(req.session.userId ?? "");

    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    // The export contains personal data; never let a browser or proxy cache it.
    res.set("Cache-Control", "no-store");

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Account data exported",
      body: result.data,
    });
  },
);

export const deleteAccountController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await deleteAccountService(
      req.session.userId ?? "",
      req.body.password,
    );

    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    // The account (and its sessions) are gone; clear the browser cookie too.
    const signOut = await auth.api
      .signOut({
        headers: fromNodeHeaders(req.headers),
        asResponse: true,
      })
      .catch(() => null);
    if (signOut) forwardAuthCookies(res, signOut);

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { message: result.message },
    });
  },
);

export const logoutUserController = tryCatchFn(
  async (req: Request, res: Response) => {
    const signOut = await auth.api
      .signOut({
        headers: fromNodeHeaders(req.headers),
        asResponse: true,
      })
      .catch(() => null);
    if (signOut) forwardAuthCookies(res, signOut);

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Logout successful",
      body: { message: "Logout successful." },
    });
  },
);

const requireActor = (req: Request, res: Response) => {
  const userId = req.session.userId;
  if (!userId) {
    sendErrorResponse(res, 401, "Access denied. Please log in.");
    return null;
  }
  return { userId, headers: fromNodeHeaders(req.headers) };
};

export const updateProfileController = tryCatchFn(
  async (req: Request, res: Response) => {
    const actor = requireActor(req, res);
    if (!actor) return;
    const result = await updateUserProfileService({
      userId: actor.userId,
      name: req.body.name,
      phone: req.body.phone,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Profile updated.",
      body: result.user,
    });
  },
);

export const listSessionsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const actor = requireActor(req, res);
    if (!actor) return;
    const result = await listUserSessionsService(actor.headers);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Sessions retrieved.",
      body: result.sessions,
    });
  },
);

export const revokeSessionController = tryCatchFn(
  async (req: Request, res: Response) => {
    const actor = requireActor(req, res);
    if (!actor) return;
    const result = await revokeUserSessionService({
      headers: actor.headers,
      sessionId: String(req.params.sessionId),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);

export const revokeOtherSessionsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const actor = requireActor(req, res);
    if (!actor) return;
    const result = await revokeOtherSessionsService(actor.headers);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);

export const enableTwoFactorController = tryCatchFn(
  async (req: Request, res: Response) => {
    const actor = requireActor(req, res);
    if (!actor) return;
    const result = await enableTwoFactorService({
      headers: actor.headers,
      password: req.body.password,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Scan the code, then confirm with a 6-digit code.",
      body: { totpURI: result.totpURI, backupCodes: result.backupCodes },
    });
  },
);

export const confirmTwoFactorController = tryCatchFn(
  async (req: Request, res: Response) => {
    const actor = requireActor(req, res);
    if (!actor) return;
    const result = await confirmTwoFactorService({
      headers: actor.headers,
      code: req.body.code,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    forwardAuthCookies(res, result.authResponse);
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);

export const disableTwoFactorController = tryCatchFn(
  async (req: Request, res: Response) => {
    const actor = requireActor(req, res);
    if (!actor) return;
    const result = await disableTwoFactorService({
      headers: actor.headers,
      password: req.body.password,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);

export const verifyLoginTwoFactorController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await verifyLoginTwoFactorService({
      headers: fromNodeHeaders(req.headers),
      code: req.body.code,
      method: req.body.method,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    forwardAuthCookies(res, result.authResponse);
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);

export const enableEmailTwoFactorController = tryCatchFn(
  async (req: Request, res: Response) => {
    const actor = requireActor(req, res);
    if (!actor) return;
    const result = await enableEmailTwoFactorService({
      headers: actor.headers,
      password: req.body.password,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);

export const sendTwoFactorOtpController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await sendTwoFactorOtpService(fromNodeHeaders(req.headers));
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);

export const verifyLoginBackupController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await verifyLoginBackupService({
      headers: fromNodeHeaders(req.headers),
      code: req.body.code,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    forwardAuthCookies(res, result.authResponse);
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);
