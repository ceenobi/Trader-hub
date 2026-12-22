import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  createCustomerService,
  deleteCustomerService,
  getCustomerService,
  getReceivablesAgingService,
  listCustomersService,
  rotateCustomerStatementLinkService,
  updateCustomerService,
} from "../services/customer.service.js";

export const listCustomersController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await listCustomersService(
      tenant.id,
      req.query as unknown as Parameters<typeof listCustomersService>[1],
      tenant.storeIds,
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Customers retrieved.",
      body: result,
    });
  },
);

export const createCustomerController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await createCustomerService(tenant.id, userId, req.body);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 201, {
      success: true,
      message: "Customer added.",
      body: result.customer,
    });
  },
);

export const getCustomerController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await getCustomerService(
      tenant.id,
      req.params.customerId as string,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Customer retrieved.",
      body: {
        customer: result.customer,
        invoices: result.invoices,
        statementUrl: result.statementUrl,
      },
    });
  },
);

export const updateCustomerController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await updateCustomerService(
      tenant.id,
      req.params.customerId as string,
      req.body,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Customer updated.",
      body: result.customer,
    });
  },
);

export const deleteCustomerController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await deleteCustomerService(
      tenant.id,
      req.params.customerId as string,
      req.session.userId,
      tenant.storeIds,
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

export const rotateCustomerStatementLinkController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await rotateCustomerStatementLinkService(
      tenant.id,
      req.params.customerId as string,
      req.session.userId,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Statement link reset.",
      body: { statementUrl: result.statementUrl },
    });
  },
);

export const getReceivablesAgingController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const aging = await getReceivablesAgingService(tenant.id, tenant.storeIds);
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Receivables aging retrieved.",
      body: aging,
    });
  },
);
