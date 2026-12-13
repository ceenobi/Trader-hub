import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  archiveProductService,
  createProductService,
  getProductService,
  getProductsService,
  restoreProductService,
  updateProductService,
  type ListProductsQuery,
} from "../services/product.service.js";
import { getProductSalesService } from "../services/product-sales.service.js";

export const listProductsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await getProductsService(
      tenant.id,
      req.query as unknown as ListProductsQuery,
      tenant.role !== "staff",
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Products retrieved.",
      body: result,
    });
  },
);

export const getProductController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await getProductService(
      tenant.id,
      req.params.productId as string,
      tenant.role !== "staff",
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Product retrieved.",
      body: result.product,
    });
  },
);

export const getProductSalesController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await getProductSalesService(
      tenant.id,
      req.params.productId as string,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Product sales retrieved.",
      body: result.sales,
    });
  },
);

export const updateProductController = tryCatchFn(  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await updateProductService(
      tenant.id,
      req.params.productId as string,
      req.body,
      tenant.role !== "staff",
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Product updated successfully.",
      body: result.product.toObject({ virtuals: true }),
    });
  },
);

export const archiveProductController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await archiveProductService(
      tenant.id,
      req.params.productId as string,
      String(req.query.purge ?? "") === "true",
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.archived
        ? "Product archived successfully."
        : "Product permanently deleted.",
      body: { archived: result.archived },
    });
  },
);

export const restoreProductController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await restoreProductService(
      tenant.id,
      req.params.productId as string,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Product restored successfully.",
      body: result.product.toObject({ virtuals: true }),
    });
  },
);

export const createProductController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await createProductService(
      tenant.id,
      req.body,
      tenant.role !== "staff",
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 201, {
      success: true,
      message: "Product created successfully.",
      body: result.product.toObject({ virtuals: true }),
    });
  },
);
