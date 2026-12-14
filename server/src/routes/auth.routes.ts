import { Router } from "express";
import {
  validateFormData,
  validateParams,
} from "../middlewares/schema.middleware.js";
import {
  backupCodeSchema,
  deleteAccountSchema,
  forgotPasswordSchema,
  loginSchema,
  resendOtpSchema,
  resetPasswordSchema,
  sessionIdParamSchema,
  signUpSchema,
  twoFactorCodeSchema,
  twoFactorLoginCodeSchema,
  twoFactorPasswordSchema,
  updateProfileSchema,
  verifyEmailSchema,
} from "../libs/validations.js";
import {
  confirmTwoFactorController,
  deleteAccountController,
  disableTwoFactorController,
  enableTwoFactorController,
  enableEmailTwoFactorController,
  exportAccountController,
  forgotPasswordController,
  getAuthProvidersController,
  getUserController,
  listSessionsController,
  listUsersController,
  loginUserController,
  logoutUserController,
  registerUserController,
  resendOtpController,
  resetPasswordController,
  revokeOtherSessionsController,
  revokeSessionController,
  sendTwoFactorOtpController,
  verifyLoginBackupController,
  updateProfileController,
  verifyEmailController,
  verifyLoginTwoFactorController,
} from "../controllers/auth.controller.js";
import { strictLimiter } from "../middlewares/ratelimit.middleware.js";
import {
  requireAdmin,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";

const router = Router();

router.get("/providers", getAuthProvidersController);

router.post(
  "/register",
  strictLimiter,
  validateFormData(signUpSchema),
  registerUserController,
);

router.post(
  "/login",
  strictLimiter,
  validateFormData(loginSchema),
  loginUserController,
);

router.post(
  "/verify-account",
  strictLimiter,
  validateFormData(verifyEmailSchema),
  verifyEmailController,
);

router.post(
  "/resend-otp",
  strictLimiter,
  validateFormData(resendOtpSchema),
  resendOtpController,
);

router.post(
  "/forgot-password",
  strictLimiter,
  validateFormData(forgotPasswordSchema),
  forgotPasswordController,
);

router.post(
  "/reset-password",
  strictLimiter,
  validateFormData(resetPasswordSchema),
  resetPasswordController,
);

router.get(
  "/account/export",
  strictLimiter,
  verifySession,
  requireVerifiedEmail,
  exportAccountController,
);

router.delete(
  "/account",
  strictLimiter,
  verifySession,
  requireVerifiedEmail,
  validateFormData(deleteAccountSchema),
  deleteAccountController,
);

router.get("/me", verifySession, getUserController);

router.patch(
  "/profile",
  verifySession,
  validateFormData(updateProfileSchema),
  updateProfileController,
);

router.get("/sessions", verifySession, listSessionsController);

router.delete(
  "/sessions/:sessionId",
  strictLimiter,
  verifySession,
  validateParams(sessionIdParamSchema),
  revokeSessionController,
);

router.post(
  "/sessions/revoke-others",
  verifySession,
  revokeOtherSessionsController,
);

router.post(
  "/2fa/enable",
  strictLimiter,
  verifySession,
  validateFormData(twoFactorPasswordSchema),
  enableTwoFactorController,
);

router.post(
  "/2fa/confirm",
  verifySession,
  validateFormData(twoFactorCodeSchema),
  confirmTwoFactorController,
);

router.post(
  "/2fa/disable",
  strictLimiter,
  verifySession,
  validateFormData(twoFactorPasswordSchema),
  disableTwoFactorController,
);

// The pending 2FA cookie exists but no session does, so no verifySession.
router.post(
  "/2fa/verify-login",
  strictLimiter,
  validateFormData(twoFactorLoginCodeSchema),
  verifyLoginTwoFactorController,
);

router.get("/users", strictLimiter, verifySession, requireAdmin, listUsersController);

router.post("/logout", verifySession, logoutUserController);

export default router;
router.post(
  "/2fa/enable-email",
  strictLimiter,
  verifySession,
  validateFormData(twoFactorPasswordSchema),
  enableEmailTwoFactorController,
);

// Pending 2FA cookie only; sends the emailed code.
router.post("/2fa/send-otp", strictLimiter, sendTwoFactorOtpController);

router.post(
  "/2fa/verify-backup",
  strictLimiter,
  validateFormData(backupCodeSchema),
  verifyLoginBackupController,
);
