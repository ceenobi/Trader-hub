import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import { listTenantAudit } from "../services/audit.service.js";

/**
 * The tenant's own activity trail. Tenant scope comes from the authenticated
 * membership (`requireTenant`), never from the query string, so a crafted
 * request cannot read another trader's rows.
 */
export const listAuditController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await listTenantAudit(
      tenant.id,
      req.query as unknown as Parameters<typeof listTenantAudit>[1],
      tenant.storeIds,
    );

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Activity retrieved.",
      body: result,
    });
  },
);
