import { Router } from "express";
import {
  archiveProductController,
  createProductController,
  getProductController,
  getProductSalesController,
  listProductsController,
  restoreProductController,
  updateProductController,
} from "../controllers/product.controller.js";
import {
  createProductSchema,
  listProductsQuerySchema,
  productIdParamSchema,
  updateProductSchema,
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
import { cacheMiddleware } from "../middlewares/cache.middleware.js";

const router = Router();

router.get(
  "/",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateQuery(listProductsQuerySchema),
  cacheMiddleware(60, { listNamespace: "products" }),
  listProductsController,
);

router.get(
  "/:productId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateParams(productIdParamSchema),
  getProductController,
);

router.get(
  "/:productId/sales",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateParams(productIdParamSchema),
  getProductSalesController,
);

router.patch(
  "/:productId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(productIdParamSchema),
  validateFormData(updateProductSchema),
  updateProductController,
);

router.delete(
  "/:productId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(productIdParamSchema),
  archiveProductController,
);

router.post(
  "/:productId/restore",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(productIdParamSchema),
  restoreProductController,
);

router.post(
  "/",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateFormData(createProductSchema),
  createProductController,
);

export default router;
