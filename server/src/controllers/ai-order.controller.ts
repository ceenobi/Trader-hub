import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  buildOrderDraftService,
  buildPurchaseReceiptDraftService,
  learnOrderAliasesService,
} from "../services/ai-order.service.js";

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

/** A reviewed draft was applied: remember the trader's words for next time. */
export const learnOrderAliasesController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await learnOrderAliasesService({
      tenantId: tenant.id,
      matches: req.body.matches,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Thanks - this business's matching just got better.",
      body: { learned: result.learned },
    });
  },
);

/** Reads a supplier receipt into suggested receive quantities (no writes). */
export const createPurchaseReceiptDraftController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await buildPurchaseReceiptDraftService({
      tenantId: tenant.id,
      actorId: userId,
      actorRole: tenant.role,
      purchaseOrderId: req.body.purchaseOrderId,
      photo: req.body.photo,
      scope: tenant.storeIds,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Receipt draft ready.",
      body: result.draft,
    });
  },
);
