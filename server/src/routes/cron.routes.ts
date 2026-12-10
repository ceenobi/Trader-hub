import { Router } from "express";
import { expireSubscriptionsController } from "../controllers/subscription.controller.js";
import { verifyCronSecret } from "../middlewares/auth.middleware.js";

const router = Router();

/**
 * GET /cron-subscriptions
 * Marks stale trials and expired paid periods as expired. Protected by the
 * CRON_SECRET header check. Mounted before session/body middleware.
 */
router.get("/", verifyCronSecret, expireSubscriptionsController);

export default router;
