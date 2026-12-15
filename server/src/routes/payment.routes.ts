import { Router } from "express";
import {
  downloadPaymentReceiptController,
  getPaymentController,
  getPaymentRangeSummaryController,
  listPaymentsController,
  recordPaymentRefundController,
} from "../controllers/payment.controller.js";
import {
  listPaymentsQuerySchema,
  paymentIdParamSchema,
  paymentRangeQuerySchema,
  recordRefundSchema,
} from "../libs/validations.js";
import {
  requireTenant,
  requireTenantRole,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";
import {
  validateFormData,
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

// A refund reopens an invoice, so it is an owner/manager action, not staff.
// Deliberately not behind requireActiveSubscription: correcting the ledger must
// stay possible even if the trader's own subscription has lapsed, otherwise the
// books stay wrong for as long as they are unpaid.
router.post(
  "/:paymentId/refunds",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  validateParams(paymentIdParamSchema),
  validateFormData(recordRefundSchema),
  recordPaymentRefundController,
);

export default router;
