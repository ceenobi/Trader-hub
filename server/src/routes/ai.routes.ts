import { Router } from "express";
import { createOrderDraftController } from "../controllers/ai-order.controller.js";
import { orderDraftSchema } from "../libs/validations.js";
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

export default router;
