import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  createStoreService,
  deleteStoreService,
  listTenantStoresService,
  setDefaultStoreService,
  setStoreArchivedService,
  updateStoreService,
} from "../services/store.service.js";
import { getLocationPerformanceService } from "../services/location-performance.service.js";

export const listStoresController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const stores = await listTenantStoresService(
      tenant.id,
      (req.query as { archived?: boolean }).archived === true,
      tenant.storeIds,
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Stores retrieved.",
      body: stores,
    });
  },
);

export const updateStoreController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await updateStoreService(
      tenant.id,
      req.params.storeId as string,
      req.body,
      req.session.userId,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Location updated successfully.",
      body: result.store.toObject({ virtuals: true }),
    });
  },
);

export const setDefaultStoreController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await setDefaultStoreService(
      tenant.id,
      req.params.storeId as string,
      req.session.userId,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Default location updated.",
      body: result.store.toObject({ virtuals: true }),
    });
  },
);

export const archiveStoreController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await setStoreArchivedService(
      tenant.id,
      req.params.storeId as string,
      req.body.archived,
      req.session.userId,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: req.body.archived
        ? "Location archived."
        : "Location restored.",
      body: result.store.toObject({ virtuals: true }),
    });
  },
);

export const deleteStoreController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await deleteStoreService(
      tenant.id,
      req.params.storeId as string,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Location deleted successfully.",
      body: {},
    });
  },
);

export const createStoreController = tryCatchFn(
  async (req: Request, res: Response) => {
    const ownerId = req.session.userId;
    const tenant = req.tenant;
    if (!ownerId || !tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const store = await createStoreService(
      tenant.id,
      ownerId,
      tenant.role,
      req.body,
    );

    return sendSuccessResponse(res, 201, {
      success: true,
      message: "Store created successfully.",
      body: store.toObject({ virtuals: true }),
    });
  },
);

export const getStorePerformanceController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await getLocationPerformanceService(
      tenant.id,
      req.params.storeId as string,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Location performance retrieved.",
      body: result.performance,
    });
  },
);
