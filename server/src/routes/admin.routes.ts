import { Router } from "express";
import {
  adminBusinessDetailController,
  adminListAuditController,
  adminListBusinessesController,
  adminListWebhookEventsController,
  adminOperationsController,
  adminOverviewController,
  adminPausePaymentsController,
  adminRestoreBusinessController,
  adminResumePaymentsController,
  adminSuspendBusinessController,
} from "../controllers/admin.controller.js";
import {
  adminEmptyQuerySchema,
  adminListAuditQuerySchema,
  adminListBusinessesQuerySchema,
  adminListWebhookEventsQuerySchema,
  adminPausePaymentsSchema,
  adminRestoreBusinessSchema,
  adminResumePaymentsSchema,
  adminSuspendBusinessSchema,
  adminTenantIdParamSchema,
} from "../libs/validations.js";
import {
  requireAdminCapability,
  requireSuperAdminCapability,
  verifySession,
} from "../middlewares/auth.middleware.js";
import { noStore } from "../middlewares/cache.middleware.js";
import { strictLimiter } from "../middlewares/ratelimit.middleware.js";
import {
  validateFormData,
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

// Phase 2 business controls: super_admin only. The service owns the single
// transition audit row; read routes stay available to both staff roles.
router.post(
  "/businesses/:tenantId/suspend",
  requireSuperAdminCapability,
  validateParams(adminTenantIdParamSchema),
  validateFormData(adminSuspendBusinessSchema),
  adminSuspendBusinessController,
);

router.post(
  "/businesses/:tenantId/restore",
  requireSuperAdminCapability,
  validateParams(adminTenantIdParamSchema),
  validateFormData(adminRestoreBusinessSchema),
  adminRestoreBusinessController,
);

router.post(
  "/businesses/:tenantId/payments/pause",
  requireSuperAdminCapability,
  validateParams(adminTenantIdParamSchema),
  validateFormData(adminPausePaymentsSchema),
  adminPausePaymentsController,
);

router.post(
  "/businesses/:tenantId/payments/resume",
  requireSuperAdminCapability,
  validateParams(adminTenantIdParamSchema),
  validateFormData(adminResumePaymentsSchema),
  adminResumePaymentsController,
);

export default router;
