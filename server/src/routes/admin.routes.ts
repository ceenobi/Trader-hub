import { Router } from "express";
import { adminListAuditController } from "../controllers/admin.controller.js";
import { adminListAuditQuerySchema } from "../libs/validations.js";
import { requireAdminCapability, verifySession } from "../middlewares/auth.middleware.js";
import { validateQuery } from "../middlewares/schema.middleware.js";

const router = Router();

// Ownashop staff only. The read is itself written to the audit trail by the
// controller, so support access is never invisible to the trader.
router.get(
  "/audit",
  verifySession,
  requireAdminCapability,
  validateQuery(adminListAuditQuerySchema),
  adminListAuditController,
);

export default router;
