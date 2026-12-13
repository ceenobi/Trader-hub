import { Router } from "express";
import {
  cancelTransferController,
  createTransferController,
  dispatchTransferController,
  getTransferController,
  listTransfersController,
  listTransferSuggestionsController,
  receiveTransferController,
} from "../controllers/stock-transfer.controller.js";
import {
  cancelTransferSchema,
  createTransferSchema,
  dispatchTransferSchema,
  receiveTransferSchema,
  transferIdParamSchema,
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
} from "../middlewares/schema.middleware.js";

const router = Router();

router.use(
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager", "staff"),
);

router.get("/", listTransfersController);
router.get("/suggestions", listTransferSuggestionsController);
router.get(
  "/:transferId",
  validateParams(transferIdParamSchema),
  getTransferController,
);
router.post(
  "/",
  requireActiveSubscription,
  validateFormData(createTransferSchema),
  createTransferController,
);
router.patch(
  "/:transferId/dispatch",
  requireActiveSubscription,
  validateParams(transferIdParamSchema),
  validateFormData(dispatchTransferSchema),
  dispatchTransferController,
);
router.patch(
  "/:transferId/received",
  requireActiveSubscription,
  validateParams(transferIdParamSchema),
  validateFormData(receiveTransferSchema),
  receiveTransferController,
);
router.patch(
  "/:transferId/cancel",
  requireActiveSubscription,
  validateParams(transferIdParamSchema),
  validateFormData(cancelTransferSchema),
  cancelTransferController,
);

export default router;
