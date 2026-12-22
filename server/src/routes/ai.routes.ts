import { Router } from "express";
import { createOrderDraftController } from "../controllers/ai-order.controller.js";
import {
  orderDraftSchema,
  orderPhotoDraftSchema,
  orderVoiceDraftSchema,
} from "../libs/validations.js";
import {
  requireActiveSubscription,
  requireTenant,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";
import { validateFormData } from "../middlewares/schema.middleware.js";
import { customRateLimiter } from "../middlewares/ratelimit.middleware.js";

const router = Router();

router.use(
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireActiveSubscription,
);

// Each call costs a model request; the monthly cap is checked again in the
// service, this limiter stops bursts.
router.post(
  "/order-draft",
  customRateLimiter(10),
  validateFormData(orderDraftSchema),
  createOrderDraftController,
);

// The photo arrives as a data URL; app.ts mounts an authenticated, larger
// JSON parser for this path before the global 1 MB one.
router.post(
  "/order-draft/photo",
  customRateLimiter(10),
  validateFormData(orderPhotoDraftSchema),
  createOrderDraftController,
);

// A recording arrives as a data URL; app.ts mounts an authenticated, larger
// JSON parser for this path before the global 1 MB one.
router.post(
  "/order-draft/voice",
  customRateLimiter(10),
  validateFormData(orderVoiceDraftSchema),
  createOrderDraftController,
);

export default router;
