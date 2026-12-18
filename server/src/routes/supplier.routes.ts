import { Router } from "express";
import {
  createSupplierController,
  deactivateSupplierController,
  getSupplierController,
  listSuppliersController,
  updateSupplierController,
} from "../controllers/supplier.controller.js";
import {
  createSupplierSchema,
  listSuppliersQuerySchema,
  supplierIdParamSchema,
  updateSupplierSchema,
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
  validateQuery(listSuppliersQuerySchema),
  listSuppliersController,
);

router.post(
  "/",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateFormData(createSupplierSchema),
  createSupplierController,
);

router.get(
  "/:supplierId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateParams(supplierIdParamSchema),
  getSupplierController,
);

router.patch(
  "/:supplierId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(supplierIdParamSchema),
  validateFormData(updateSupplierSchema),
  updateSupplierController,
);

router.delete(
  "/:supplierId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  requireActiveSubscription,
  validateParams(supplierIdParamSchema),
  deactivateSupplierController,
);

export default router;
