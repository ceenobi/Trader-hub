import { Router } from "express";
import {
  downloadPaymentReceiptController,
  getPaymentController,
  getPaymentRangeSummaryController,
  listPaymentsController,
} from "../controllers/payment.controller.js";
import {
  listPaymentsQuerySchema,
  paymentIdParamSchema,
  paymentRangeQuerySchema,
} from "../libs/validations.js";
import {
  requireTenant,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";
import {
  validateParams,
  validateQuery,
} from "../middlewares/schema.middleware.js";

const router = Router();

router.get(
  "/",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateQuery(listPaymentsQuerySchema),
  listPaymentsController,
);

router.get(
  "/summary",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateQuery(paymentRangeQuerySchema),
  getPaymentRangeSummaryController,
);

router.get(
  "/:paymentId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateParams(paymentIdParamSchema),
  getPaymentController,
);

router.get(
  "/:paymentId/receipt.pdf",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateParams(paymentIdParamSchema),
  downloadPaymentReceiptController,
);

export default router;
