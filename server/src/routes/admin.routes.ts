import { Router } from "express";
import {
  adminApplySubscriptionPaymentController,
  adminApproveVerificationController,
  adminBusinessDetailController,
  adminCreateStaffController,
  adminDemoteStaffController,
  adminListAuditController,
  adminListBusinessesController,
  adminListStaffController,
  adminListVerificationsController,
  adminListWebhookEventsController,
  adminOperationsController,
  adminOverviewController,
  adminPausePaymentsController,
  adminPromoteStaffController,
  adminReconcileSubscriptionController,
  adminRejectVerificationController,
  adminResetStaffTwoFactorController,
  adminRestoreBusinessController,
  adminRestoreStaffController,
  adminResumePaymentsController,
  adminRetryEmailQueueEntryController,
  adminRetryWebhookEventController,
  adminRevokeStaffSessionsController,
  adminSuspendBusinessController,
  adminSuspendStaffController,
} from "../controllers/admin.controller.js";
import {
  adminApplySubscriptionPaymentSchema,
  adminApproveVerificationSchema,
  adminCreateStaffSchema,
  adminDemoteStaffSchema,
  adminEmailQueueEntryIdParamSchema,
  adminEmptyQuerySchema,
  adminListAuditQuerySchema,
  adminListBusinessesQuerySchema,
  adminListStaffQuerySchema,
  adminListVerificationsQuerySchema,
  adminListWebhookEventsQuerySchema,
  adminPausePaymentsSchema,
  adminPromoteStaffSchema,
  adminReconcileSubscriptionSchema,
  adminRejectVerificationSchema,
  adminResetStaffTwoFactorSchema,
  adminRestoreBusinessSchema,
  adminRestoreStaffSchema,
  adminResumePaymentsSchema,
  adminRetryEmailQueueEntrySchema,
  adminRetryWebhookEventSchema,
  adminRevokeStaffSessionsSchema,
  adminStaffUserIdParamSchema,
  adminSuspendBusinessSchema,
  adminSuspendStaffSchema,
  adminTenantIdParamSchema,
  adminVerificationIdParamSchema,
  adminWebhookEventIdParamSchema,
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

// Identity verification review is available to BOTH staff roles
// (`admin` and `super_admin`); reads and mutations are audited.
router.get(
  "/verifications",
  validateQuery(adminListVerificationsQuerySchema),
  adminListVerificationsController,
);

router.post(
  "/verifications/:submissionId/approve",
  validateParams(adminVerificationIdParamSchema),
  validateFormData(adminApproveVerificationSchema),
  adminApproveVerificationController,
);

router.post(
  "/verifications/:submissionId/reject",
  validateParams(adminVerificationIdParamSchema),
  validateFormData(adminRejectVerificationSchema),
  adminRejectVerificationController,
);

// Phase 3 support actions: super_admin only, local records only (no provider
// API calls), confirmation-protected and audited by the service on change.
router.post(
  "/webhook-events/:eventId/retry",
  requireSuperAdminCapability,
  validateParams(adminWebhookEventIdParamSchema),
  validateFormData(adminRetryWebhookEventSchema),
  adminRetryWebhookEventController,
);

router.post(
  "/email-queue/:emailId/retry",
  requireSuperAdminCapability,
  validateParams(adminEmailQueueEntryIdParamSchema),
  validateFormData(adminRetryEmailQueueEntrySchema),
  adminRetryEmailQueueEntryController,
);

// Platform staff directory and super-admin-only staff management. Stable
// `/staff` routes are declared before `/staff/:userId/...` mutations.
router.get(
  "/staff",
  validateQuery(adminListStaffQuerySchema),
  adminListStaffController,
);

router.post(
  "/staff",
  requireSuperAdminCapability,
  validateFormData(adminCreateStaffSchema),
  adminCreateStaffController,
);

router.post(
  "/staff/:userId/promote",
  requireSuperAdminCapability,
  validateParams(adminStaffUserIdParamSchema),
  validateFormData(adminPromoteStaffSchema),
  adminPromoteStaffController,
);

router.post(
  "/staff/:userId/demote",
  requireSuperAdminCapability,
  validateParams(adminStaffUserIdParamSchema),
  validateFormData(adminDemoteStaffSchema),
  adminDemoteStaffController,
);

router.post(
  "/staff/:userId/suspend",
  requireSuperAdminCapability,
  validateParams(adminStaffUserIdParamSchema),
  validateFormData(adminSuspendStaffSchema),
  adminSuspendStaffController,
);

router.post(
  "/staff/:userId/restore",
  requireSuperAdminCapability,
  validateParams(adminStaffUserIdParamSchema),
  validateFormData(adminRestoreStaffSchema),
  adminRestoreStaffController,
);

router.post(
  "/staff/:userId/revoke-sessions",
  requireSuperAdminCapability,
  validateParams(adminStaffUserIdParamSchema),
  validateFormData(adminRevokeStaffSessionsSchema),
  adminRevokeStaffSessionsController,
);

router.post(
  "/staff/:userId/reset-2fa",
  requireSuperAdminCapability,
  validateParams(adminStaffUserIdParamSchema),
  validateFormData(adminResetStaffTwoFactorSchema),
  adminResetStaffTwoFactorController,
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

router.post(
  "/businesses/:tenantId/subscription/reconcile",
  requireSuperAdminCapability,
  validateParams(adminTenantIdParamSchema),
  validateFormData(adminReconcileSubscriptionSchema),
  adminReconcileSubscriptionController,
);

router.post(
  "/businesses/:tenantId/subscription/apply-payment",
  requireSuperAdminCapability,
  validateParams(adminTenantIdParamSchema),
  validateFormData(adminApplySubscriptionPaymentSchema),
  adminApplySubscriptionPaymentController,
);

export default router;
