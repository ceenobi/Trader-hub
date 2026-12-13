import { Router } from "express";
import {
  createCustomerController,
  deleteCustomerController,
  getCustomerController,
  getReceivablesAgingController,
  listCustomersController,
  updateCustomerController,
} from "../controllers/customer.controller.js";
import {
  createCustomerSchema,
  customerIdParamSchema,
  listCustomersQuerySchema,
  updateCustomerSchema,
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
  validateQuery(listCustomersQuerySchema),
  listCustomersController,
);

router.post(
  "/",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateFormData(createCustomerSchema),
  createCustomerController,
);

router.get(
  "/aging",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  getReceivablesAgingController,
);

router.get(
  "/:customerId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateParams(customerIdParamSchema),
  getCustomerController,
);

router.patch(
  "/:customerId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(customerIdParamSchema),
  validateFormData(updateCustomerSchema),
  updateCustomerController,
);

router.delete(
  "/:customerId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(customerIdParamSchema),
  deleteCustomerController,
);

export default router;
