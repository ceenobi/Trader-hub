import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import { listStoreActivityService } from "../services/location-activity.service.js";
import {
  adjustStockService,
  stocktakeService,
} from "../services/stock-adjustment.service.js";
import { isStoreInScope, storeAccessDenied } from "../libs/store-scope.js";

export const adjustStockController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await adjustStockService(
      tenant.id,
      userId,
      req.params.storeId as string,
      req.body,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {
        previousQuantity: result.previousQuantity,
        newQuantity: result.newQuantity,
        delta: result.delta,
      },
    });
  },
);

export const stocktakeController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await stocktakeService(
      tenant.id,
      userId,
      req.params.storeId as string,
      req.body.items,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { checked: result.checked, changed: result.changed },
    });
  },
);

export const storeActivityController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const storeId = req.params.storeId as string;
    if (!isStoreInScope(tenant.storeIds, storeId)) {
      const denied = storeAccessDenied();
      return sendErrorResponse(res, denied.status, denied.message);
    }

    const activities = await listStoreActivityService(
      tenant.id,
      storeId,
      Number(req.query.limit ?? 30),
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Location activity retrieved.",
      body: activities,
    });
  },
);
