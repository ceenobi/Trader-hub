import { Router } from "express";
import { validateFormData } from "../middlewares/schema.middleware.js";
import {
  deleteAccountSchema,
  forgotPasswordSchema,
  loginSchema,
  resendOtpSchema,
  resetPasswordSchema,
  signUpSchema,
  verifyEmailSchema,
} from "../libs/validations.js";
import {
  deleteAccountController,
  exportAccountController,
  forgotPasswordController,
  getUserController,
  listUsersController,
  loginUserController,
  logoutUserController,
  registerUserController,
  resendOtpController,
  resetPasswordController,
  verifyEmailController,
} from "../controllers/auth.controller.js";
import { strictLimiter } from "../middlewares/ratelimit.middleware.js";
import {
  requireAdmin,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";

const router = Router();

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

router.get("/users", strictLimiter, verifySession, requireAdmin, listUsersController);

router.post("/logout", verifySession, logoutUserController);

export default router;