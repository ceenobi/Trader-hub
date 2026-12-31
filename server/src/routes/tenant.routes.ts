import { Router } from "express";
import {
  createTenantInviteController,
  getTenantController,
  getVerificationController,
  listTenantInvitesController,
  listTenantMembersController,
  removeTenantMemberController,
  revokeTenantInviteController,
  clearPayoutAccountController,
  listBanksController,
  setAiOrderCaptureController,
  setPayoutAccountController,
  submitVerificationController,
  updateBusinessProfileController,
  updateTenantMemberRoleController,
} from "../controllers/tenant.controller.js";
import { getDataQualityController } from "../controllers/data-quality.controller.js";
import {
  updateTenantMemberSchema,
  createTenantInviteSchema,
  payoutAccountSchema,
  setAiOrderCaptureSchema,
  updateBusinessProfileSchema,
  verificationSubmitSchema,
} from "../libs/validations.js";
import {
  requireTenant,
  requireTenantRole,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";
import { validateFormData } from "../middlewares/schema.middleware.js";
import { noStore } from "../middlewares/cache.middleware.js";
import { strictLimiter } from "../middlewares/ratelimit.middleware.js";

const router = Router();

router.use(verifySession, requireVerifiedEmail, requireTenant);

router.get("/", getTenantController);

router.patch(
  "/profile",
  requireTenantRole("owner"),
  validateFormData(updateBusinessProfileSchema),
  updateBusinessProfileController,
);

router.patch(
  "/payout-account",
  requireTenantRole("owner"),
  validateFormData(payoutAccountSchema),
  setPayoutAccountController,
);

router.get(
  "/banks",
  requireTenantRole("owner"),
  listBanksController,
);

router.patch(
  "/ai",
  requireTenantRole("owner"),
  validateFormData(setAiOrderCaptureSchema),
  setAiOrderCaptureController,
);

// Tier 1 identity verification: owner-only submission and status. Identity
// responses are never cached.
router.get(
  "/verification",
  noStore,
  requireTenantRole("owner"),
  getVerificationController,
);

router.post(
  "/verification",
  strictLimiter,
  noStore,
  requireTenantRole("owner"),
  validateFormData(verificationSubmitSchema),
  submitVerificationController,
);

// Housekeeping suggestions (possible duplicate customers/products); read-only.
router.get(
  "/data-quality",
  requireTenantRole("owner", "manager"),
  getDataQualityController,
);

router.delete(
  "/payout-account",
  requireTenantRole("owner"),
  clearPayoutAccountController,
);

router.get(
  "/members",
  requireTenantRole("owner", "manager"),
  listTenantMembersController,
);

router.patch(
  "/members/:userId",
  requireTenantRole("owner"),
  validateFormData(updateTenantMemberSchema),
  updateTenantMemberRoleController,
);

router.delete(
  "/members/:userId",
  requireTenantRole("owner", "manager"),
  removeTenantMemberController,
);

router.get(
  "/invites",
  requireTenantRole("owner", "manager"),
  listTenantInvitesController,
);

router.post(
  "/invites",
  requireTenantRole("owner", "manager"),
  validateFormData(createTenantInviteSchema),
  createTenantInviteController,
);

router.delete(
  "/invites/:inviteId",
  requireTenantRole("owner", "manager"),
  revokeTenantInviteController,
);

export default router;
