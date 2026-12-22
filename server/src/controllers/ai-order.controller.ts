import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import { buildOrderDraftService } from "../services/ai-order.service.js";

/**
 * Parses a trader's message into an invoice draft. It writes only the usage
 * count and an audit row - never an invoice.
 */
export const createOrderDraftController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await buildOrderDraftService({
      tenantId: tenant.id,
      actorId: userId,
      actorRole: tenant.role,
      text: req.body.text,
      photo: req.body.photo,
      audio: req.body.audio,
      storeId: req.body.storeId,
      scope: tenant.storeIds,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Order draft ready.",
      body: result.draft,
    });
  },
);
