import { Router } from "express";
import {
  createInvoiceController,
  getInvoiceController,
  listInvoicesController,
  recordInvoicePaymentController,
  rotateInvoiceTokenController,
  voidInvoiceController,
} from "../controllers/invoice.controller.js";
import {
  createInvoiceSchema,
  invoiceIdParamSchema,
  listInvoicesQuerySchema,
  recordInvoicePaymentSchema,
} from "../libs/validations.js";
import {
  requireActiveSubscription,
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
  validateQuery(listInvoicesQuerySchema),
  listInvoicesController,
);

router.post(
  "/",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateFormData(createInvoiceSchema),
  createInvoiceController,
);

router.get(
  "/:invoiceId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateParams(invoiceIdParamSchema),
  getInvoiceController,
);

router.post(
  "/:invoiceId/void",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  requireActiveSubscription,
  validateParams(invoiceIdParamSchema),
  voidInvoiceController,
);

router.post(
  "/:invoiceId/rotate-token",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  requireActiveSubscription,
  validateParams(invoiceIdParamSchema),
  rotateInvoiceTokenController,
);

router.post(
  "/:invoiceId/payments",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(invoiceIdParamSchema),
  validateFormData(recordInvoicePaymentSchema),
  recordInvoicePaymentController,
);

export default router;
