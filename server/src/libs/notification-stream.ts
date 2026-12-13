import logger from "../config/logger.js";
import notificationModel from "../models/notification.model.js";

type Subscriber = {
  tenantId: string;
  send: (event: "notifications" | "revoked", data?: string) => void;
};

const subscribers = new Set<Subscriber>();

let changeStream: ReturnType<typeof notificationModel.watch> | null = null;
let resumeToken: unknown;
let retryTimer: NodeJS.Timeout | null = null;
let stopping = false;
const fanOut = (tenantId: string, event: "notifications" | "revoked") => {
  for (const subscriber of subscribers) {
    if (subscriber.tenantId !== tenantId) continue;
    try {
      subscriber.send(event);
    } catch (error) {
      logger.warn({ err: error }, "Notification stream subscriber failed");
    }
  }
};

const openChangeStream = () => {
  if (stopping) return;
  try {
    changeStream = notificationModel.watch(
      [{ $match: { operationType: "insert" } }],
      {
        ...(resumeToken ? { resumeAfter: resumeToken as never } : {}),
        fullDocument: "updateLookup",
      },
    );

    changeStream.on("change", (change) => {
      resumeToken = change._id;
      if (change.operationType !== "insert") return;
      const tenantId = change.fullDocument?.tenantId?.toString();
      if (tenantId) fanOut(tenantId, "notifications");
    });

    changeStream.on("error", (error: Error) => {
      logger.warn({ err: error }, "Notification change stream error");
      void changeStream?.close().catch(() => undefined);
      changeStream = null;
      scheduleReconnect();
    });

    changeStream.on("close", () => {
      changeStream = null;
      scheduleReconnect();
    });

    logger.info("Notification change stream connected");
  } catch (error) {
    logger.warn({ err: error }, "Notification change stream failed to open");
    scheduleReconnect();
  }
};

const scheduleReconnect = () => {
  if (stopping || retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    openChangeStream();
  }, 5_000);
};

/** Opens the single change stream this process needs for SSE fan-out. */
export const startNotificationStream = (): void => {
  if (changeStream || retryTimer) return;
  openChangeStream();
};

export const stopNotificationStream = async (): Promise<void> => {
  stopping = true;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  await changeStream?.close().catch(() => undefined);
  changeStream = null;
};

/**
 * Registers a connected SSE client. Returns the unsubscribe function; the
 * caller owns the response lifecycle.
 */
export const subscribeToNotifications = (
  tenantId: string,
  send: Subscriber["send"],
): (() => void) => {
  const subscriber: Subscriber = { tenantId, send };
  subscribers.add(subscriber);
  startNotificationStream();
  return () => {
    subscribers.delete(subscriber);
  };
};

/** Ends every stream for a tenant, e.g. when access is removed. */
export const revokeTenantStreams = (tenantId: string): void => {
  fanOut(tenantId, "revoked");
};
