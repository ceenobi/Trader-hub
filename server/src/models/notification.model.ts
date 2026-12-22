import mongoose, { type Document } from "mongoose";
import {
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
} from "../libs/notification-types.js";

/**
 * One row per business event, shared by the whole team. Read and dismissed
 * state is per-user through arrays, so a small team doesn't need a row per
 * person. `audience` keeps owner-only items (billing) out of staff views.
 */
export interface INotification extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  type: string;
  /** Location this event belongs to. Absent for tenant-wide rows. */
  storeId?: mongoose.Types.ObjectId;
  audience: "all" | "owner";
  title: string;
  message?: string;
  href?: string;
  dedupeKey?: string;
  readBy: mongoose.Types.ObjectId[];
  dismissedBy: mongoose.Types.ObjectId[];
  createdAt: Date;
}

const NotificationSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    type: { type: String, required: true, trim: true },
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      default: null,
    },
    audience: {
      type: String,
      enum: ["all", "owner"],
      default: "all",
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    message: { type: String, trim: true, maxlength: 300 },
    href: { type: String, trim: true, maxlength: 300 },
    // Makes a replayed event harmless even if a transition guard is ever lost.
    dedupeKey: { type: String, trim: true },
    readBy: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
    },
    dismissedBy: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
    },
  },
  {
    collection: "notifications",
    timestamps: { createdAt: true, updatedAt: false },
  },
);

NotificationSchema.index({ tenantId: 1, createdAt: -1 });
NotificationSchema.index({ tenantId: 1, storeId: 1, createdAt: -1 });
NotificationSchema.index({ createdAt: 1 });
NotificationSchema.index(
  { dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: "string" } },
  },
);

const notificationModel: mongoose.Model<INotification> =
  (mongoose.models.Notification as mongoose.Model<INotification> | undefined) ??
  mongoose.model<INotification>("Notification", NotificationSchema);

export default notificationModel;

/** Per-user mute settings, keyed by user (not business). */
export interface INotificationPreference extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  mutedCategories: NotificationCategory[];
}

const NotificationPreferenceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    mutedCategories: {
      type: [{ type: String, enum: [...NOTIFICATION_CATEGORIES] }],
      default: [],
    },
  },
  { collection: "notification_preferences", timestamps: true },
);

export const notificationPreferenceModel: mongoose.Model<INotificationPreference> =
  (mongoose.models.NotificationPreference as
    | mongoose.Model<INotificationPreference>
    | undefined) ??
  mongoose.model<INotificationPreference>(
    "NotificationPreference",
    NotificationPreferenceSchema,
  );
