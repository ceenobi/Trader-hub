import { Router } from "express";
import { runNotificationCronController } from "../controllers/notification.controller.js";
import { verifyCronSecret } from "../middlewares/auth.middleware.js";

const router = Router();

router.get("/", verifyCronSecret, runNotificationCronController);

export default router;
