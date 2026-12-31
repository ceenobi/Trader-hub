import type { Request, Response } from "express";
import type { z } from "zod";
import { Types } from "mongoose";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  attachTenantSummaries,
  listPlatformAudit,
  listTenantAudit,
  recordRequestAudit,
  resolveActorRole,
} from "../services/audit.service.js";
import { clientIpFromRequest } from "../libs/client-ip.js";
import {
  restoreTenantService,
  suspendTenantService,
} from "../services/tenant-suspension.service.js";
import {
  pauseTenantPaymentsService,
  resumeTenantPaymentsService,
} from "../services/tenant-payments.service.js";
import tenantModel from "../models/tenant.model.js";
import { getAdminOverview } from "../services/admin-overview.service.js";
import {
  getBusinessDetail,
  listBusinesses,
} from "../services/admin-businesses.service.js";
import {
  getOperationsHealth,
  listAdminWebhookEvents,
} from "../services/admin-operations.service.js";
import {
  createAdminStaff,
  demoteStaffService,
  listAdminStaff,
  promoteStaffService,
  resetStaffTwoFactorService,
  restoreStaffService,
  revokeStaffSessionsService,
  suspendStaffService,
} from "../services/admin-staff.service.js";
import {
  applySubscriptionPaymentService,
  reconcileSubscriptionService,
} from "../services/admin-subscription-repair.service.js";
import { retryEmailQueueEntryService } from "../services/admin-email-retry.service.js";
import { retryWebhookEventService } from "../services/admin-webhook-retry.service.js";
import {
  approveVerificationService,
  listAdminVerificationsService,
  rejectVerificationService,
} from "../services/admin-verifications.service.js";
import type {
  adminApplySubscriptionPaymentSchema,
  adminCreateStaffSchema,
  adminDemoteStaffSchema,
  adminEmailQueueEntryIdParamSchema,
  adminListAuditQuerySchema,
  adminListBusinessesQuerySchema,
  adminListStaffQuerySchema,
  adminListWebhookEventsQuerySchema,
  adminPausePaymentsSchema,
  adminPromoteStaffSchema,
  adminReconcileSubscriptionSchema,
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
  adminWebhookEventIdParamSchema,
  adminApproveVerificationSchema,
  adminListVerificationsQuerySchema,
  adminRejectVerificationSchema,
  adminVerificationIdParamSchema,
} from "../libs/validations.js";

type AdminListAuditQuery = z.infer<typeof adminListAuditQuerySchema>;

export const adminOverviewController = tryCatchFn(
  async (req: Request, res: Response) => {
    const overview = await getAdminOverview();

    await recordRequestAudit(req, {
      tenantId: null,
      action: "admin_overview_viewed",
      targetType: "platform",
      summary: "Viewed the platform overview",
      metadata: { alerts: overview.alerts.length },
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Overview retrieved.",
      body: overview,
    });
  },
);

export const adminListBusinessesController = tryCatchFn(
  async (req: Request, res: Response) => {
    const query = req.query as unknown as z.infer<
      typeof adminListBusinessesQuerySchema
    >;
    const result = await listBusinesses(query);

    await recordRequestAudit(req, {
      tenantId: null,
      action: "admin_businesses_listed",
      targetType: "platform",
      summary: "Viewed the business directory",
      metadata: {
        page: result.page,
        limit: result.limit,
        rows: result.items.length,
        total: result.total,
        hasSearch: Boolean(query.search),
        ...(query.status && { status: query.status }),
        ...(query.subscriptionStatus && {
          subscriptionStatus: query.subscriptionStatus,
        }),
      },
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Businesses retrieved.",
      body: result,
    });
  },
);

export const adminBusinessDetailController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { tenantId } = req.params as unknown as z.infer<
      typeof adminTenantIdParamSchema
    >;
    const detail = await getBusinessDetail(tenantId);
    if (!detail) {
      return sendErrorResponse(res, 404, "Business not found.");
    }

    await recordRequestAudit(req, {
      tenantId,
      action: "admin_business_viewed",
      targetType: "tenant",
      targetId: tenantId,
      summary: `Viewed ${detail.business.name}`,
      metadata: {
        team: detail.team.length,
        recentPayments: detail.recentPayments.length,
      },
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Business retrieved.",
      body: detail,
    });
  },
);

/**
 * Support read of one trader's audit trail, or the platform-wide trail when
 * no business is selected. Deliberately logs itself: the point of the trail
 * is that nobody - including Ownashop staff - reads history without leaving
 * a row.
 */
export const adminListAuditController = tryCatchFn(
  async (req: Request, res: Response) => {
    const query = req.query as unknown as AdminListAuditQuery;

    if (query.tenantId) {
      const tenantId = query.tenantId;
      const tenant = await tenantModel
        .findById(new Types.ObjectId(tenantId))
        .select("name")
        .lean();
      if (!tenant) {
        return sendErrorResponse(res, 404, "Business not found.");
      }

      const result = await listTenantAudit(tenantId, query);
      const tenantSummary = { id: tenant._id.toString(), name: tenant.name };
      const items = result.items.map((item) => ({
        ...item,
        tenant: tenantSummary,
      }));

      await recordRequestAudit(req, {
        tenantId,
        action: "admin_tenant_audit_viewed",
        targetType: "tenant",
        targetId: tenantId,
        summary: `Viewed the activity trail of ${tenant.name}`,
        metadata: { rows: items.length, total: result.total },
      });

      return sendSuccessResponse(res, 200, {
        success: true,
        message: "Activity retrieved.",
        body: { ...result, items },
      });
    }

    const result = await listPlatformAudit(query);

    await recordRequestAudit(req, {
      tenantId: null,
      action: "admin_platform_audit_viewed",
      targetType: "platform",
      summary: "Viewed the platform audit trail",
      metadata: { rows: result.items.length, total: result.total },
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Activity retrieved.",
      body: result,
    });
  },
);

export const adminOperationsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const operations = await getOperationsHealth();

    await recordRequestAudit(req, {
      tenantId: null,
      action: "admin_operations_viewed",
      targetType: "platform",
      summary: "Viewed operations health",
      metadata: { jobs: operations.crons.length },
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Operations health retrieved.",
      body: operations,
    });
  },
);

export const adminListWebhookEventsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const query = req.query as unknown as z.infer<
      typeof adminListWebhookEventsQuerySchema
    >;
    const result = await listAdminWebhookEvents(query);

    await recordRequestAudit(req, {
      tenantId: query.tenantId ?? null,
      action: "admin_webhook_events_viewed",
      ...(query.tenantId
        ? { targetType: "tenant", targetId: query.tenantId }
        : { targetType: "platform" }),
      summary: "Viewed webhook delivery events",
      metadata: {
        rows: result.items.length,
        total: result.total,
        ...(query.outcome && { outcome: query.outcome }),
        ...(query.eventType && { eventType: query.eventType }),
        hasReference: Boolean(query.reference),
        hasRange: Boolean(query.from || query.to),
      },
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Webhook events retrieved.",
      body: result,
    });
  },
);

const adminControlActor = (req: Request) => ({
  actorId: req.session?.userId ?? null,
  actorRole: resolveActorRole(req),
  ip: clientIpFromRequest(req),
  userAgent: req.get("user-agent") ?? undefined,
});

/**
 * Phase 2 business controls. Each service owns the single transition audit
 * row, so controllers never call `recordRequestAudit`.
 */
export const adminSuspendBusinessController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { tenantId } = req.params as unknown as z.infer<
      typeof adminTenantIdParamSchema
    >;
    const { reason } = req.body as z.infer<typeof adminSuspendBusinessSchema>;
    const result = await suspendTenantService({
      tenantId,
      reason,
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Business suspended."
        : "Business was already suspended.",
      body: { changed: result.changed },
    });
  },
);

export const adminRestoreBusinessController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { tenantId } = req.params as unknown as z.infer<
      typeof adminTenantIdParamSchema
    >;
    const { reason } = req.body as z.infer<typeof adminRestoreBusinessSchema>;
    const result = await restoreTenantService({
      tenantId,
      ...(reason !== undefined && { reason }),
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Business restored."
        : "Business was not suspended.",
      body: { changed: result.changed },
    });
  },
);

export const adminPausePaymentsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { tenantId } = req.params as unknown as z.infer<
      typeof adminTenantIdParamSchema
    >;
    const { reason } = req.body as z.infer<typeof adminPausePaymentsSchema>;
    const result = await pauseTenantPaymentsService({
      tenantId,
      reason,
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Online payments paused."
        : "Online payments were already paused.",
      body: { changed: result.changed },
    });
  },
);

export const adminResumePaymentsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { tenantId } = req.params as unknown as z.infer<
      typeof adminTenantIdParamSchema
    >;
    const { reason } = req.body as z.infer<typeof adminResumePaymentsSchema>;
    const result = await resumeTenantPaymentsService({
      tenantId,
      ...(reason !== undefined && { reason }),
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Online payments resumed."
        : "Online payments were not paused.",
      body: { changed: result.changed },
    });
  },
);

/**
 * Platform staff directory and super-admin-only staff management. Reads are
 * available to both staff roles and are audited here; mutations own their
 * single audit row inside the service / grant core.
 */
export const adminListStaffController = tryCatchFn(
  async (req: Request, res: Response) => {
    const query = req.query as unknown as z.infer<
      typeof adminListStaffQuerySchema
    >;
    const result = await listAdminStaff(query);

    await recordRequestAudit(req, {
      tenantId: null,
      action: "admin_staff_listed",
      targetType: "platform",
      summary: "Viewed the platform staff directory",
      metadata: {
        page: result.page,
        limit: result.limit,
        rows: result.items.length,
        total: result.total,
        hasSearch: Boolean(query.search),
        ...(query.role && { role: query.role }),
        ...(query.status && { status: query.status }),
      },
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Staff retrieved.",
      body: result,
    });
  },
);

export const adminCreateStaffController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { name, email, role } = req.body as z.infer<
      typeof adminCreateStaffSchema
    >;
    const result = await createAdminStaff({
      name,
      email,
      role,
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 201, {
      success: true,
      message:
        "Staff account created. Copy the one-time password now; it will not be shown again.",
      body: {
        staff: result.staff,
        oneTimePassword: result.oneTimePassword,
      },
    });
  },
);

export const adminPromoteStaffController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { userId } = req.params as unknown as z.infer<
      typeof adminStaffUserIdParamSchema
    >;
    const { reason } = req.body as z.infer<
      typeof adminPromoteStaffSchema
    >;
    const result = await promoteStaffService({
      userId,
      ...(reason !== undefined && { reason }),
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Staff member promoted to super admin."
        : "Staff member is already a super admin.",
      body: { changed: result.changed },
    });
  },
);

export const adminDemoteStaffController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { userId } = req.params as unknown as z.infer<
      typeof adminStaffUserIdParamSchema
    >;
    const { reason } = req.body as z.infer<typeof adminDemoteStaffSchema>;
    const result = await demoteStaffService({
      userId,
      ...(reason !== undefined && { reason }),
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Staff member moved to admin."
        : "Staff member is already an admin.",
      body: { changed: result.changed },
    });
  },
);

export const adminSuspendStaffController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { userId } = req.params as unknown as z.infer<
      typeof adminStaffUserIdParamSchema
    >;
    const { reason } = req.body as z.infer<typeof adminSuspendStaffSchema>;
    const result = await suspendStaffService({
      userId,
      reason,
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Staff account suspended."
        : "Staff account was already suspended.",
      body: { changed: result.changed },
    });
  },
);

export const adminRestoreStaffController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { userId } = req.params as unknown as z.infer<
      typeof adminStaffUserIdParamSchema
    >;
    const { reason } = req.body as z.infer<typeof adminRestoreStaffSchema>;
    const result = await restoreStaffService({
      userId,
      ...(reason !== undefined && { reason }),
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Staff account restored."
        : "Staff account was not suspended.",
      body: { changed: result.changed },
    });
  },
);

export const adminRevokeStaffSessionsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { userId } = req.params as unknown as z.infer<
      typeof adminStaffUserIdParamSchema
    >;
    const { reason } = req.body as z.infer<
      typeof adminRevokeStaffSessionsSchema
    >;
    const result = await revokeStaffSessionsService({
      userId,
      ...(reason !== undefined && { reason }),
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Staff sessions revoked."
        : "Staff member had no active sessions.",
      body: { changed: result.changed },
    });
  },
);

export const adminResetStaffTwoFactorController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { userId } = req.params as unknown as z.infer<
      typeof adminStaffUserIdParamSchema
    >;
    const { reason } = req.body as z.infer<
      typeof adminResetStaffTwoFactorSchema
    >;
    const result = await resetStaffTwoFactorService({
      userId,
      reason,
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Two-factor authentication reset."
        : "Two-factor authentication was not enabled.",
      body: { changed: result.changed },
    });
  },
);

/**
 * Phase 3 support actions: local-only webhook retry, email retry/requeue and
 * subscription/trial repair. Like Phase 2 each service owns the single audit
 * row, so these handlers only translate the result.
 */
export const adminRetryWebhookEventController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { eventId } = req.params as unknown as z.infer<
      typeof adminWebhookEventIdParamSchema
    >;
    const { reason } = req.body as z.infer<
      typeof adminRetryWebhookEventSchema
    >;
    const result = await retryWebhookEventService({
      eventId,
      reason,
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { changed: result.changed },
    });
  },
);

export const adminRetryEmailQueueEntryController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { emailId } = req.params as unknown as z.infer<
      typeof adminEmailQueueEntryIdParamSchema
    >;
    const { reason } = req.body as z.infer<
      typeof adminRetryEmailQueueEntrySchema
    >;
    const result = await retryEmailQueueEntryService({
      emailId,
      reason,
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { changed: result.changed },
    });
  },
);

export const adminReconcileSubscriptionController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { tenantId } = req.params as unknown as z.infer<
      typeof adminTenantIdParamSchema
    >;
    const { reason } = req.body as z.infer<
      typeof adminReconcileSubscriptionSchema
    >;
    const result = await reconcileSubscriptionService({
      tenantId,
      reason,
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { changed: result.changed },
    });
  },
);

export const adminApplySubscriptionPaymentController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { tenantId } = req.params as unknown as z.infer<
      typeof adminTenantIdParamSchema
    >;
    const { reason } = req.body as z.infer<
      typeof adminApplySubscriptionPaymentSchema
    >;
    const result = await applySubscriptionPaymentService({
      tenantId,
      reason,
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { changed: result.changed },
    });
  },
);

export const adminListVerificationsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const query = req.query as unknown as z.infer<
      typeof adminListVerificationsQuerySchema
    >;
    const result = await listAdminVerificationsService(query);
    await recordRequestAudit(req, {
      tenantId: null,
      action: "admin_verifications_listed",
      targetType: "platform",
      summary: "Viewed identity verification submissions",
      metadata: {
        page: result.page,
        limit: result.limit,
        status: query.status,
        rows: result.items.length,
        total: result.total,
      },
    });
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Verifications retrieved.",
      body: result,
    });
  },
);

export const adminApproveVerificationController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { submissionId } = req.params as unknown as z.infer<
      typeof adminVerificationIdParamSchema
    >;
    const { reason } = req.body as z.infer<
      typeof adminApproveVerificationSchema
    >;
    const result = await approveVerificationService({
      submissionId,
      ...(reason !== undefined && { reason }),
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Verification approved."
        : "Verification was already approved.",
      body: { changed: result.changed },
    });
  },
);

export const adminRejectVerificationController = tryCatchFn(
  async (req: Request, res: Response) => {
    const { submissionId } = req.params as unknown as z.infer<
      typeof adminVerificationIdParamSchema
    >;
    const { reason } = req.body as z.infer<
      typeof adminRejectVerificationSchema
    >;
    const result = await rejectVerificationService({
      submissionId,
      reason,
      actor: adminControlActor(req),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.changed
        ? "Verification rejected."
        : "Verification was already rejected.",
      body: { changed: result.changed },
    });
  },
);

// Kept for callers that still import the shape helper directly.
export { attachTenantSummaries };
