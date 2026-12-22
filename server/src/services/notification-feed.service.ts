import { Types } from "mongoose";
import logger from "../config/logger.js";
import notificationModel, {
  notificationPreferenceModel,
} from "../models/notification.model.js";
import {
  NOTIFICATION_CATEGORIES,
  typesForCategories,
  type NotificationCategory,
} from "../libs/notification-types.js";
import type { TenantRole } from "../types/tenant.js";
import { scopeStoreFilter, type StoreScope } from "../libs/store-scope.js";

type ServiceError = { success: false; status: number; message: string };

export type StoredNotification = {
  _id: string;
  type: string;
  title: string;
  message?: string;
  href?: string;
  read: boolean;
  createdAt: Date;
};

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

/**
 * Best-effort: a missing notification must never fail the payment, invite, or
 * other action that produced it. A duplicate `dedupeKey` is a retry, not an
 * error.
 */
export const createNotification = async (input: {
  tenantId: Types.ObjectId | string;
  /** Location the event belongs to; omit for tenant-wide rows. */
  storeId?: string;
  type: string;
  title: string;
  message?: string;
  href?: string;
  audience?: "all" | "owner";
  dedupeKey?: string;
}): Promise<void> => {
  try {
    const storeId =
      input.storeId && Types.ObjectId.isValid(input.storeId)
        ? new Types.ObjectId(input.storeId)
        : null;
    await notificationModel.create({
      tenantId: new Types.ObjectId(input.tenantId.toString()),
      ...(storeId && { storeId }),
      type: input.type,
      audience: input.audience ?? "all",
      title: input.title,
      ...(input.message && { message: input.message }),
      ...(input.href && { href: input.href }),
      ...(input.dedupeKey && { dedupeKey: input.dedupeKey }),
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) return;
    logger.warn(
      { err: error, type: input.type },
      "Notification could not be stored",
    );
  }
};

export const listNotificationInboxService = async ({
  tenantId,
  userId,
  actorRole,
  scope = null,
  unreadOnly,
  page,
  limit,
}: {
  tenantId: string;
  userId: string;
  actorRole: TenantRole;
  scope?: StoreScope;
  unreadOnly: boolean;
  page: number;
  limit: number;
}): Promise<{
  success: true;
  items: StoredNotification[];
  unreadCount: number;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const userObjectId = new Types.ObjectId(userId);
  const preferences = await notificationPreferenceModel
    .findOne({ userId: userObjectId })
    .lean();
  const mutedTypes = typesForCategories(preferences?.mutedCategories ?? []);

  const visible = {
    tenantId: tenantObjectId,
    dismissedBy: { $ne: userObjectId },
    // Owner-only items (billing) never reach staff or managers.
    ...(actorRole !== "owner" && { audience: "all" as const }),
    // Scoped members only see events for their locations; tenant-wide rows
    // stay with the owner and unrestricted managers.
    ...scopeStoreFilter(scope),
    ...(mutedTypes.length > 0 && { type: { $nin: mutedTypes } }),
  };
  const filter = {
    ...visible,
    ...(unreadOnly && { readBy: { $ne: userObjectId } }),
  };

  const [documents, total, unreadCount] = await Promise.all([
    notificationModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    notificationModel.countDocuments(filter),
    notificationModel.countDocuments({
      ...visible,
      readBy: { $ne: userObjectId },
    }),
  ]);

  return {
    success: true,
    items: documents.map((document) => ({
      _id: document._id.toString(),
      type: document.type,
      title: document.title,
      ...(document.message && { message: document.message }),
      ...(document.href && { href: document.href }),
      read: document.readBy.some((id) => id.toString() === userId),
      createdAt: document.createdAt,
    })),
    unreadCount,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const markNotificationReadService = async ({
  tenantId,
  userId,
  scope = null,
  notificationId,
}: {
  tenantId: string;
  userId: string;
  scope?: StoreScope;
  notificationId: string;
}): Promise<{ success: true; message: string } | ServiceError> => {
  const notification = await notificationModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(notificationId),
      tenantId: new Types.ObjectId(tenantId),
      ...scopeStoreFilter(scope),
    },
    { $addToSet: { readBy: new Types.ObjectId(userId) } },
    { returnDocument: "after" },
  );

  if (!notification) {
    return { success: false, status: 404, message: "Notification not found." };
  }
  return { success: true, message: "Notification marked as read." };
};

export const markAllNotificationsReadService = async ({
  tenantId,
  userId,
  scope = null,
}: {
  tenantId: string;
  userId: string;
  scope?: StoreScope;
}): Promise<{ success: true; message: string; updated: number }> => {
  const userObjectId = new Types.ObjectId(userId);
  const result = await notificationModel.updateMany(
    {
      tenantId: new Types.ObjectId(tenantId),
      dismissedBy: { $ne: userObjectId },
      readBy: { $ne: userObjectId },
      ...scopeStoreFilter(scope),
    },
    { $addToSet: { readBy: userObjectId } },
  );

  return {
    success: true,
    message: "Notifications marked as read.",
    updated: result.modifiedCount,
  };
};

/** Hides an item for this user only; other team members keep it. */
export const dismissNotificationService = async ({
  tenantId,
  userId,
  actorRole,
  scope = null,
  notificationId,
}: {
  tenantId: string;
  userId: string;
  actorRole: TenantRole;
  scope?: StoreScope;
  notificationId: string;
}): Promise<{ success: true; message: string } | ServiceError> => {
  const notification = await notificationModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(notificationId),
      tenantId: new Types.ObjectId(tenantId),
      ...(actorRole !== "owner" && { audience: "all" }),
      ...scopeStoreFilter(scope),
    },
    { $addToSet: { dismissedBy: new Types.ObjectId(userId) } },
    { returnDocument: "after" },
  );

  if (!notification) {
    return { success: false, status: 404, message: "Notification not found." };
  }
  return { success: true, message: "Notification dismissed." };
};

export const dismissAllNotificationsService = async ({
  tenantId,
  userId,
  actorRole,
  scope = null,
}: {
  tenantId: string;
  userId: string;
  actorRole: TenantRole;
  scope?: StoreScope;
}): Promise<{ success: true; message: string; updated: number }> => {
  const userObjectId = new Types.ObjectId(userId);
  const result = await notificationModel.updateMany(
    {
      tenantId: new Types.ObjectId(tenantId),
      dismissedBy: { $ne: userObjectId },
      ...(actorRole !== "owner" && { audience: "all" }),
      ...scopeStoreFilter(scope),
    },
    { $addToSet: { dismissedBy: userObjectId } },
  );

  return {
    success: true,
    message: "Notifications cleared.",
    updated: result.modifiedCount,
  };
};

export const getNotificationPreferencesService = async (
  userId: string,
): Promise<{
  success: true;
  mutedCategories: NotificationCategory[];
}> => {
  const preferences = await notificationPreferenceModel
    .findOne({ userId: new Types.ObjectId(userId) })
    .lean();
  return {
    success: true,
    mutedCategories:
      (preferences?.mutedCategories as NotificationCategory[] | undefined) ??
      [],
  };
};

export const updateNotificationPreferencesService = async ({
  userId,
  mutedCategories,
}: {
  userId: string;
  mutedCategories: NotificationCategory[];
}): Promise<{
  success: true;
  mutedCategories: NotificationCategory[];
}> => {
  const unique = [...new Set(mutedCategories)].filter((category) =>
    NOTIFICATION_CATEGORIES.includes(category),
  );
  await notificationPreferenceModel.findOneAndUpdate(
    { userId: new Types.ObjectId(userId) },
    { $set: { mutedCategories: unique } },
    { upsert: true, returnDocument: "after" },
  );
  return { success: true, mutedCategories: unique };
};
