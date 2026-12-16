import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  listTenantAudit,
  recordRequestAudit,
} from "../services/audit.service.js";
import tenantModel from "../models/tenant.model.js";
import type { adminListAuditQuerySchema } from "../libs/validations.js";
import type { z } from "zod";

/**
 * Support read of one trader's audit trail. Deliberately logs itself: the
 * point of the trail is that nobody - including Ownashop staff - reads a
 * trader's history without leaving a row. Direct database access cannot be
 * logged by application code; the runbook covers that as an operational rule.
 */
export const adminListAuditController = tryCatchFn(
  async (req: Request, res: Response) => {
    const query = req.query as unknown as z.infer<
      typeof adminListAuditQuerySchema
    >;

    const tenant = await tenantModel
      .findById(query.tenantId)
      .select("name")
      .lean();
    if (!tenant) {
      return sendErrorResponse(res, 404, "Business not found.");
    }

    const result = await listTenantAudit(query.tenantId, query);

    await recordRequestAudit(req, {
      tenantId: query.tenantId,
      action: "admin_tenant_audit_viewed",
      targetType: "tenant",
      targetId: query.tenantId,
      summary: `Viewed the activity trail of ${tenant.name}`,
      metadata: { rows: result.items.length, total: result.total },
    });

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Activity retrieved.",
      body: result,
    });
  },
);
