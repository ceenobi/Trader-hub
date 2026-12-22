import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  createSupplierService,
  deactivateSupplierService,
  getSupplierService,
  listSuppliersService,
  updateSupplierService,
} from "../services/supplier.service.js";

export const listSuppliersController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await listSuppliersService(
      tenant.id,
      req.query as unknown as Parameters<typeof listSuppliersService>[1],
      tenant.storeIds,
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Suppliers retrieved.",
      body: result,
    });
  },
);

export const getSupplierController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await getSupplierService(
      tenant.id,
      req.params.supplierId as string,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Supplier retrieved.",
      body: {
        supplier: result.supplier,
        recentOrders: result.recentOrders,
      },
    });
  },
);

export const createSupplierController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await createSupplierService(
      tenant.id,
      userId,
      req.body,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 201, {
      success: true,
      message: "Supplier added.",
      body: { supplier: result.supplier },
    });
  },
);

export const updateSupplierController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await updateSupplierService(
      tenant.id,
      userId,
      req.params.supplierId as string,
      req.body,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Supplier updated.",
      body: { supplier: result.supplier },
    });
  },
);

export const deactivateSupplierController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await deactivateSupplierService(
      tenant.id,
      userId,
      req.params.supplierId as string,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);
