import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import { getDataQualityReportService } from "../services/data-quality.service.js";

/** Read-only duplicate suggestions; nothing is merged here. */
export const getDataQualityController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const report = await getDataQualityReportService(tenant.id);
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Data check complete.",
      body: report,
    });
  },
);
