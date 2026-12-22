import type { Request, Response } from "express";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  cancelTransferService,
  createTransferService,
  dispatchTransferService,
  getTransferService,
  listTransferSuggestionsService,
  listTransfersService,
  receiveTransferService,
} from "../services/stock-transfer.service.js";

const requireActor = (req: Request, res: Response) => {
  const tenant = req.tenant;
  const actorId = req.session.userId;
  if (!tenant || !actorId) {
    sendErrorResponse(res, 401, "Access denied. Please log in.");
    return null;
  }
  return { tenantId: tenant.id, actorId, scope: tenant.storeIds };
};

export const listTransfersController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const transfers = await listTransfersService(
      context.tenantId,
      context.scope,
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Transfers retrieved.",
      body: transfers,
    });
  },
);

export const listTransferSuggestionsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await listTransferSuggestionsService(
      context.tenantId,
      context.scope,
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Transfer suggestions retrieved.",
      body: result.suggestions,
    });
  },
);

export const getTransferController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await getTransferService(
      context.tenantId,
      req.params.transferId as string,
      context.scope,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Transfer retrieved.",
      body: result.transfer,
    });
  },
);

export const createTransferController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await createTransferService(
      context.tenantId,
      context.actorId,
      req.body,
      context.scope,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 201, {
      success: true,
      message: "Transfer requested.",
      body: result.transfer.toObject({ virtuals: true }),
    });
  },
);

export const dispatchTransferController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await dispatchTransferService(
      context.tenantId,
      req.params.transferId as string,
      context.actorId,
      req.body,
      context.scope,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Stock marked as on the way.",
      body: result.transfer.toObject({ virtuals: true }),
    });
  },
);

export const receiveTransferController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await receiveTransferService(
      context.tenantId,
      req.params.transferId as string,
      context.actorId,
      req.body,
      context.scope,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Stock received at destination.",
      body: result.transfer.toObject({ virtuals: true }),
    });
  },
);

export const cancelTransferController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await cancelTransferService(
      context.tenantId,
      req.params.transferId as string,
      context.actorId,
      req.body,
      context.scope,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Transfer cancelled.",
      body: result.transfer.toObject({ virtuals: true }),
    });
  },
);
