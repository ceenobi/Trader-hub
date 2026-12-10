import { Router } from "express";
import { checkLowStockCron } from "../controllers/lowstock.controller.js";
import { verifyCronSecret } from "../middlewares/auth.middleware.js";

const router = Router();

/**
 * GET /cron-low-stock
 * Queues one threshold-based low-stock email per affected product per day.
 * Protected by the CRON_SECRET header check. Mounted before body parsers/session.
 */
router.get("/", verifyCronSecret, checkLowStockCron);

export default router;
