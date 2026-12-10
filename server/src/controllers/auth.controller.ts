import type { Request, Response } from "express";
import type {} from "../types/express.js";
import {
  forgotPasswordService,
  getUserService,
  listUsersService,
  loginUserService,
  registerUserService,
  resendOtpService,
  resetPasswordService,
  verifyEmailService,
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
import { regenerateSession, saveSession } from "../libs/session.js";
import type { AuthResponse } from "../types/auth.js";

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
    const result = await loginUserService(req.body);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    await regenerateSession(req);
    req.session.userId = result.user._id;
    req.session.role = result.user.role;
    req.session.tenantId = result.user.tenantId;
    req.session.tenantRole = result.user.tenantRole;
    await saveSession(req);

    return sendSuccessResponse<AuthResponse["body"]>(res, 200, {
      success: true,
      message: "Logged in successfully",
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

    const result = await verifyEmailService(email, otp);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    // Verifying the code proves control of the inbox, so sign the user in and
    // let them continue straight to onboarding.
    await regenerateSession(req);
    req.session.userId = result.user._id;
    req.session.role = result.user.role;
    req.session.tenantId = result.user.tenantId;
    req.session.tenantRole = result.user.tenantRole;
    await saveSession(req);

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
    const result = await forgotPasswordService(req.body.email);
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

    await new Promise<void>((resolve) => {
      req.session.destroy(() => resolve());
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { message: result.message },
    });
  },
);

export const logoutUserController = tryCatchFn(
  async (req: Request, res: Response) => {
    await new Promise<void>((resolve, reject) => {
      req.session.destroy((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Logout successful",
      body: { message: "Logout successful." },
    });
  },
);
