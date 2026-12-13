import { Router } from "express";
import {
  dismissAllNotificationsController,
  dismissNotificationController,
  getNotificationPreferencesController,
  listNotificationInboxController,
  listNotificationsController,
  markAllNotificationsReadController,
  markNotificationReadController,
  notificationStreamController,
  updateNotificationPreferencesController,
} from "../controllers/notification.controller.js";
import {
  notificationIdParamSchema,
  notificationInboxQuerySchema,
  notificationPreferencesSchema,
} from "../libs/validations.js";
import {
  requireTenant,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";
import {
  validateFormData,
  validateParams,
  validateQuery,
} from "../middlewares/schema.middleware.js";

const router = Router();

router.use(verifySession, requireVerifiedEmail, requireTenant);

// Derived "needs attention" items: the source for badges.
router.get("/", listNotificationsController);

// Live updates over SSE (long-lived; registered before the JSON endpoints).
router.get("/stream", notificationStreamController);

// Stored history with per-user read, dismissed, and muted state.
router.get(
  "/inbox",
  validateQuery(notificationInboxQuerySchema),
  listNotificationInboxController,
);
router.get("/preferences", getNotificationPreferencesController);
router.patch(
  "/preferences",
  validateFormData(notificationPreferencesSchema),
  updateNotificationPreferencesController,
);
router.patch("/read-all", markAllNotificationsReadController);
router.post("/dismiss-all", dismissAllNotificationsController);
router.patch(
  "/:notificationId/read",
  validateParams(notificationIdParamSchema),
  markNotificationReadController,
);
router.delete(
  "/:notificationId",
  validateParams(notificationIdParamSchema),
  dismissNotificationController,
);

export default router;
