import { Router } from "express";
import { checkUploadCron } from "../controllers/upload.controller.js";
import { verifyCronSecret } from "../middlewares/auth.middleware.js";

const router = Router();

/**
 * GET /cron-uploads
 * Deletes product images that were uploaded but never claimed by a product
 * after 24 hours. Protected by the CRON_SECRET header check. Mounted before
 * session/body middleware.
 */
router.get("/", verifyCronSecret, checkUploadCron);

export default router;
