import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  cancelPurchaseOrderService,
  createPurchaseOrderService,
  getPurchaseOrderService,
  listPurchaseOrdersService,
  listRestockSuggestionsService,
  orderPurchaseOrderService,
  receivePurchaseOrderService,
  returnPurchaseOrderService,
  updatePurchaseOrderService,
} from "../services/purchase-order.service.js";

export const listPurchaseOrdersController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await listPurchaseOrdersService(
      tenant.id,
      req.query as unknown as Parameters<typeof listPurchaseOrdersService>[1],
      tenant.storeIds,
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Purchase orders retrieved.",
      body: result,
    });
  },
);

export const listRestockSuggestionsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await listRestockSuggestionsService(
      tenant.id,
      tenant.storeIds,
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Restock suggestions retrieved.",
      body: result.suggestions,
    });
  },
);

export const getPurchaseOrderController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await getPurchaseOrderService(
      tenant.id,
      req.params.purchaseOrderId as string,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Purchase order retrieved.",
      body: { purchaseOrder: result.purchaseOrder },
    });
  },
);

export const createPurchaseOrderController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await createPurchaseOrderService(
      tenant.id,
      userId,
      req.body,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 201, {
      success: true,
      message:
        result.purchaseOrder.status === "ordered"
          ? "Purchase order created and marked as ordered."
          : "Purchase order saved as a draft.",
      body: { purchaseOrder: result.purchaseOrder },
    });
  },
);

export const updatePurchaseOrderController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await updatePurchaseOrderService(
      tenant.id,
      userId,
      req.params.purchaseOrderId as string,
      req.body,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Purchase order updated.",
      body: { purchaseOrder: result.purchaseOrder },
    });
  },
);

export const orderPurchaseOrderController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await orderPurchaseOrderService(
      tenant.id,
      userId,
      req.params.purchaseOrderId as string,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Purchase order marked as ordered.",
      body: { purchaseOrder: result.purchaseOrder },
    });
  },
);

export const receivePurchaseOrderController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await receivePurchaseOrderService(
      tenant.id,
      userId,
      req.params.purchaseOrderId as string,
      req.body,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message:
        result.purchaseOrder.status === "received"
          ? "All items received. Stock updated."
          : "Receipt recorded. Stock updated.",
      body: { purchaseOrder: result.purchaseOrder },
    });
  },
);

export const cancelPurchaseOrderController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await cancelPurchaseOrderService(
      tenant.id,
      userId,
      req.params.purchaseOrderId as string,
      req.body,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message:
        result.purchaseOrder.status === "cancelled"
          ? "Purchase order cancelled."
          : "Remaining quantities cancelled.",
      body: { purchaseOrder: result.purchaseOrder },
    });
  },
);

export const returnPurchaseOrderController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await returnPurchaseOrderService(
      tenant.id,
      userId,
      req.params.purchaseOrderId as string,
      req.body,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: `Returned ${result.unitsReturned} unit${result.unitsReturned === 1 ? "" : "s"}. Stock updated.`,
      body: { purchaseOrder: result.purchaseOrder },
    });
  },
);
