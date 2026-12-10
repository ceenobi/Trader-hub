import { Router } from "express";
import {
  createTenantInviteController,
  getTenantController,
  listTenantInvitesController,
  listTenantMembersController,
  removeTenantMemberController,
  revokeTenantInviteController,
  updateTenantMemberRoleController,
} from "../controllers/tenant.controller.js";
import { updateTenantMemberSchema, createTenantInviteSchema } from "../libs/validations.js";
import {
  requireTenant,
  requireTenantRole,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";
import { validateFormData } from "../middlewares/schema.middleware.js";

const router = Router();

router.use(verifySession, requireVerifiedEmail, requireTenant);

router.get("/", getTenantController);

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
