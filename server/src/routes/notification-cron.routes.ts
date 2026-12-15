import { Router } from "express";
import { runNotificationCronController } from "../controllers/notification.controller.js";
import { verifyCronSecret } from "../middlewares/auth.middleware.js";

const router = Router();

// GET for manual runs, POST because QStash delivers with POST by default.
router.route("/").get(verifyCronSecret, runNotificationCronController).post(verifyCronSecret, runNotificationCronController);

export default router;
