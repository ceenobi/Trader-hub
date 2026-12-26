import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import { runCronWithHeartbeat } from "../libs/cron-heartbeat.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import { listNotificationsService } from "../services/notification.service.js";
import {
  dismissAllNotificationsService,
  dismissNotificationService,
  getNotificationPreferencesService,
  listNotificationInboxService,
  markAllNotificationsReadService,
  markNotificationReadService,
  updateNotificationPreferencesService,
} from "../services/notification-feed.service.js";
import type { NotificationCategory } from "../libs/notification-types.js";
import { runNotificationCron } from "../jobs/notification-cron.js";
import { subscribeToNotifications } from "../libs/notification-stream.js";
import { getRequestAuthSession } from "../middlewares/auth.middleware.js";
import memberModel from "../models/member.model.js";

const STREAM_HEARTBEAT_MS = 25_000;
const STREAM_REVALIDATE_MS = 5 * 60_000;

/**
 * Long-lived SSE response. It sends one content-free event per notification
 * change; the client refetches through the normal filtered endpoints, so
 * audience and mute rules can never leak through the stream.
 */
export const notificationStreamController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const tenant = req.tenant;
  const userId = req.session.userId;
  if (!tenant || !userId) {
    sendErrorResponse(res, 401, "Access denied. Please log in.");
    return;
  }

  res.status(200);
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  // Reconnect delay the browser uses after a dropped connection.
  res.write("retry: 5000\n\n");

  const send = (event: string): void => {
    // EventSource drops an event with no data field, so always send one.
    res.write(`event: ${event}\ndata: {}\n\n`);
  };
  const unsubscribe = subscribeToNotifications(tenant.id, send);

  let closed = false;
  const cleanup = (): void => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearInterval(revalidate);
    unsubscribe();
    res.end();
  };

  const heartbeat = setInterval(() => {
    res.write(": ping\n\n");
  }, STREAM_HEARTBEAT_MS);

  // A stream that outlived a removed membership would keep receiving events.
  const revalidate = setInterval(() => {
    void (async () => {
      try {
        const authSession = await getRequestAuthSession(req);
        const member = await memberModel.findOne({ userId }).lean();
        if (!authSession || !member || member.status === "removed") {
          send("revoked");
          cleanup();
        }
      } catch {
        // Transient failure; the next tick retries.
      }
    })();
  }, STREAM_REVALIDATE_MS);

  req.on("close", cleanup);
};

const requireActor = (req: Request, res: Response) => {
  const tenant = req.tenant;
  const userId = req.session.userId;
  if (!tenant || !userId) {
    sendErrorResponse(res, 401, "Access denied. Please log in.");
    return null;
  }
  return {
    tenantId: tenant.id,
    actorRole: tenant.role,
    scope: tenant.storeIds,
    userId,
  };
};

export const listNotificationsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const notifications = await listNotificationsService(
      context.tenantId,
      context.actorRole,
      context.scope,
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Notifications retrieved.",
      body: notifications,
    });
  },
);

export const listNotificationInboxController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const { unread, page, limit } = req.query as unknown as {
      unread: boolean;
      page: number;
      limit: number;
    };
    const result = await listNotificationInboxService({
      tenantId: context.tenantId,
      userId: context.userId,
      actorRole: context.actorRole,
      scope: context.scope,
      unreadOnly: unread,
      page,
      limit,
    });
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Notification inbox retrieved.",
      body: {
        items: result.items,
        unreadCount: result.unreadCount,
        pagination: result.pagination,
      },
    });
  },
);

export const markNotificationReadController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await markNotificationReadService({
      tenantId: context.tenantId,
      userId: context.userId,
      scope: context.scope,
      notificationId: String(req.params.notificationId),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);

export const markAllNotificationsReadController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await markAllNotificationsReadService({
      tenantId: context.tenantId,
      userId: context.userId,
      scope: context.scope,
    });
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { updated: result.updated },
    });
  },
);

export const dismissNotificationController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await dismissNotificationService({
      tenantId: context.tenantId,
      userId: context.userId,
      actorRole: context.actorRole,
      scope: context.scope,
      notificationId: String(req.params.notificationId),
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: {},
    });
  },
);

export const dismissAllNotificationsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await dismissAllNotificationsService({
      tenantId: context.tenantId,
      userId: context.userId,
      actorRole: context.actorRole,
      scope: context.scope,
    });
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { updated: result.updated },
    });
  },
);

export const runNotificationCronController = tryCatchFn(
  async (_req: Request, res: Response) => {
    // Secret is verified by verifyCronSecret on the route.
    const result = await runCronWithHeartbeat("notifications", () =>
      runNotificationCron(),
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Notification cron job completed",
      body: result,
    });
  },
);

export const getNotificationPreferencesController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await getNotificationPreferencesService(context.userId);
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Notification preferences retrieved.",
      body: { mutedCategories: result.mutedCategories },
    });
  },
);

export const updateNotificationPreferencesController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = requireActor(req, res);
    if (!context) return;

    const result = await updateNotificationPreferencesService({
      userId: context.userId,
      mutedCategories: req.body.mutedCategories as NotificationCategory[],
    });
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Notification preferences saved.",
      body: { mutedCategories: result.mutedCategories },
    });
  },
);
