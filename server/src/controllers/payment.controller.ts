import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import { buildReceiptPdf } from "../libs/receipt-pdf.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import { recordPaymentRefundService } from "../services/refund.service.js";
import {
  getPaymentRangeSummaryService,
  getPaymentReceiptService,
  getPaymentService,
  listPaymentsService,
} from "../services/payment.service.js";
import type { PaymentRange } from "../libs/payment-metrics.js";

export const listPaymentsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await listPaymentsService(
      tenant.id,
      req.query as unknown as Parameters<typeof listPaymentsService>[1],
      tenant.storeIds,
    );
    if ("success" in result) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Payments retrieved.",
      body: result,
    });
  },
);

export const getPaymentRangeSummaryController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const { range } = req.query as { range: PaymentRange };
    const summary = await getPaymentRangeSummaryService(
      tenant.id,
      range,
      tenant.storeIds,
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Payment summary retrieved.",
      body: summary,
    });
  },
);

export const getPaymentController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await getPaymentService(
      tenant.id,
      req.params.paymentId as string,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Payment retrieved.",
      body: result.payment,
    });
  },
);

export const downloadPaymentReceiptController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await getPaymentReceiptService(
      tenant.id,
      req.params.paymentId as string,
      tenant.storeIds,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    const safeReference = result.data.reference.replace(
      /[^a-zA-Z0-9_-]/g,
      "-",
    );
    const pdf = buildReceiptPdf(result.data);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="receipt-${safeReference}.pdf"`,
    );
    res.setHeader("Cache-Control", "no-store");
    pdf.pipe(res);
    pdf.end();
  },
);

export const recordPaymentRefundController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    const userId = req.session.userId;
    if (!tenant || !userId) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await recordPaymentRefundService(
      tenant.id,
      userId,
      req.params.paymentId as string,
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
        refundedKobo: result.refundedKobo,
        refundableKobo: result.refundableKobo,
        invoice: result.invoice,
      },
    });
  },
);
