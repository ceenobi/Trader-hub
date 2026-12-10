import { Router } from "express";
import {
  createStoreController,
  deleteStoreController,
  listStoresController,
  setDefaultStoreController,
  updateStoreController,
  archiveStoreController,
} from "../controllers/store.controller.js";
import {
  adjustStockController,
  stocktakeController,
  storeActivityController,
} from "../controllers/stock-adjustment.controller.js";
import {
  activityLimitQuerySchema,
  adjustStockSchema,
  archiveStoreSchema,
  createStoreSchema,
  listStoresQuerySchema,
  stocktakeSchema,
  storeIdParamSchema,
  updateStoreSchema,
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
  validateQuery(listStoresQuerySchema),
  listStoresController,
);

router.post(
  "/",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  requireActiveSubscription,
  validateFormData(createStoreSchema),
  createStoreController,
);

router.patch(
  "/:storeId/default",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner"),
  requireActiveSubscription,
  validateParams(storeIdParamSchema),
  setDefaultStoreController,
);

router.patch(
  "/:storeId/archive",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  requireActiveSubscription,
  validateParams(storeIdParamSchema),
  validateFormData(archiveStoreSchema),
  archiveStoreController,
);

router.post(
  "/:storeId/adjustments",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(storeIdParamSchema),
  validateFormData(adjustStockSchema),
  adjustStockController,
);

router.post(
  "/:storeId/stocktake",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
  requireActiveSubscription,
  validateParams(storeIdParamSchema),
  validateFormData(stocktakeSchema),
  stocktakeController,
);

router.get(
  "/:storeId/activity",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateParams(storeIdParamSchema),
  validateQuery(activityLimitQuerySchema),
  storeActivityController,
);

router.patch(
  "/:storeId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  requireActiveSubscription,
  validateParams(storeIdParamSchema),
  validateFormData(updateStoreSchema),
  updateStoreController,
);

router.delete(
  "/:storeId",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  requireActiveSubscription,
  validateParams(storeIdParamSchema),
  deleteStoreController,
);

export default router;
