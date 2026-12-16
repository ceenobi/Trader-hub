import { Router } from "express";
import { listAuditController } from "../controllers/audit.controller.js";
import { listAuditQuerySchema } from "../libs/validations.js";
import {
  requireTenant,
  requireTenantRole,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";
import { validateQuery } from "../middlewares/schema.middleware.js";

const router = Router();

// The trail is for the people responsible for the business: an owner or a
// manager. Staff can act, but they cannot read everyone else's actions.
router.get(
  "/",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  validateQuery(listAuditQuerySchema),
  listAuditController,
);

export default router;
