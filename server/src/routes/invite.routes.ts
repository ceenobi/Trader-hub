import { Router } from "express";
import {
  acceptTenantInviteController,
  getTenantInviteController,
} from "../controllers/invite.controller.js";
import { acceptTenantInviteSchema } from "../libs/validations.js";
import { strictLimiter } from "../middlewares/ratelimit.middleware.js";
import { validateFormData } from "../middlewares/schema.middleware.js";

const router = Router();

router.get("/:token", strictLimiter, getTenantInviteController);

router.post(
  "/accept",
  strictLimiter,
  validateFormData(acceptTenantInviteSchema),
  acceptTenantInviteController,
);

export default router;
