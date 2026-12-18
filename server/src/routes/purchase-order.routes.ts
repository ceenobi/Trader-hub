import { Router } from "express";
import {
  cancelPurchaseOrderController,
  createPurchaseOrderController,
  getPurchaseOrderController,
  listPurchaseOrdersController,
  listRestockSuggestionsController,
  orderPurchaseOrderController,
  receivePurchaseOrderController,
  returnPurchaseOrderController,
  updatePurchaseOrderController,
} from "../controllers/purchase-order.controller.js";
import {
  cancelPurchaseOrderSchema,
  createPurchaseOrderSchema,
  listPurchaseOrdersQuerySchema,
  purchaseOrderIdParamSchema,
  receivePurchaseOrderSchema,
  returnPurchaseOrderSchema,
  updatePurchaseOrderSchema,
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
  validateQuery(listPurchaseOrdersQuerySchema),
  listPurchaseOrdersController,
);

router.post(
  "/",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateFormData(createPurchaseOrderSchema),
  createPurchaseOrderController,
);

router.get(
  "/suggestions",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  listRestockSuggestionsController,
);

router.get(
  "/:purchaseOrderId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateParams(purchaseOrderIdParamSchema),
  getPurchaseOrderController,
);

router.patch(
  "/:purchaseOrderId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(purchaseOrderIdParamSchema),
  validateFormData(updatePurchaseOrderSchema),
  updatePurchaseOrderController,
);

router.post(
  "/:purchaseOrderId/order",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  requireActiveSubscription,
  validateParams(purchaseOrderIdParamSchema),
  orderPurchaseOrderController,
);

router.post(
  "/:purchaseOrderId/receive",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(purchaseOrderIdParamSchema),
  validateFormData(receivePurchaseOrderSchema),
  receivePurchaseOrderController,
);

router.post(
  "/:purchaseOrderId/return",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  requireActiveSubscription,
  validateParams(purchaseOrderIdParamSchema),
  validateFormData(returnPurchaseOrderSchema),
  returnPurchaseOrderController,
);

router.post(
  "/:purchaseOrderId/cancel",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  requireActiveSubscription,
  validateParams(purchaseOrderIdParamSchema),
  validateFormData(cancelPurchaseOrderSchema),
  cancelPurchaseOrderController,
);

export default router;
