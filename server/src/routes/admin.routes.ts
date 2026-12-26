import { Router } from "express";
import {
  adminBusinessDetailController,
  adminListAuditController,
  adminListBusinessesController,
  adminListWebhookEventsController,
  adminOperationsController,
  adminOverviewController,
} from "../controllers/admin.controller.js";
import {
  adminEmptyQuerySchema,
  adminListAuditQuerySchema,
  adminListBusinessesQuerySchema,
  adminListWebhookEventsQuerySchema,
  adminTenantIdParamSchema,
} from "../libs/validations.js";
import { requireAdminCapability, verifySession } from "../middlewares/auth.middleware.js";
import { noStore } from "../middlewares/cache.middleware.js";
import { strictLimiter } from "../middlewares/ratelimit.middleware.js";
import {
  validateParams,
  validateQuery,
} from "../middlewares/schema.middleware.js";

const router = Router();

// Ownashop staff only. Every read is recorded in the audit trail by its
// controller, so support access is never invisible to the trader.
router.use(noStore, strictLimiter, verifySession, requireAdminCapability);

router.get(
  "/overview",
  validateQuery(adminEmptyQuerySchema),
  adminOverviewController,
);

router.get(
  "/businesses",
  validateQuery(adminListBusinessesQuerySchema),
  adminListBusinessesController,
);

router.get(
  "/businesses/:tenantId",
  validateParams(adminTenantIdParamSchema),
  adminBusinessDetailController,
);

router.get(
  "/audit",
  validateQuery(adminListAuditQuerySchema),
  adminListAuditController,
);

router.get(
  "/operations",
  validateQuery(adminEmptyQuerySchema),
  adminOperationsController,
);

router.get(
  "/webhook-events",
  validateQuery(adminListWebhookEventsQuerySchema),
  adminListWebhookEventsController,
);

export default router;
