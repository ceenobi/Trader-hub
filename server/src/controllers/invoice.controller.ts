import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  createInvoiceService,
  getInvoiceService,
  listInvoicesService,
  rotateInvoiceTokenService,
  voidInvoiceService,
} from "../services/invoice.service.js";
import { recordInvoicePaymentService } from "../services/invoice-payment.service.js";

export const createInvoiceController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await createInvoiceService(
      tenant.id,
      userId,
      tenant.role,
      req.body,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, result.replayed ? 200 : 201, {
      success: true,
      message: result.replayed ? "Invoice already created." : "Invoice created.",
      body: {
        invoice: result.invoice,
        token: result.token,
        payUrl: result.payUrl,
      },
    });
  },
);

export const listInvoicesController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await listInvoicesService(
      tenant.id,
      req.query as unknown as Parameters<typeof listInvoicesService>[1],
      tenant.role !== "staff",
      tenant.storeIds,
    );
    if ("success" in result) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Invoices retrieved.",
      body: result,
    });
  },
);

export const getInvoiceController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await getInvoiceService(
      tenant.id,
      req.params.invoiceId as string,
      tenant.role !== "staff",
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Invoice retrieved.",
      body: {
        invoice: result.invoice,
        payments: result.payments,
        pickList: result.pickList,
        token: result.token,
        payUrl: result.payUrl,
      },
    });
  },
);

export const voidInvoiceController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await voidInvoiceService(
      tenant.id,
      userId,
      req.params.invoiceId as string,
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

export const rotateInvoiceTokenController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await rotateInvoiceTokenService(
      tenant.id,
      req.params.invoiceId as string,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Invoice link rotated.",
      body: { token: result.token, payUrl: result.payUrl },
    });
  },
);

export const recordInvoicePaymentController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await recordInvoicePaymentService(
      tenant.id,
      userId,
      req.params.invoiceId as string,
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
        allocatedKobo: result.allocatedKobo,
        surplusKobo: result.surplusKobo,
      },
    });
  },
);
