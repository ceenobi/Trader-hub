import mongoose, { Document, Schema, Model } from "mongoose";
import {
  WEBHOOK_OUTCOMES,
  type WebhookOutcome,
} from "../types/webhook.js";

export { WEBHOOK_OUTCOMES, type WebhookOutcome };

export interface IWebhookEvent extends Document {
  _id: mongoose.Types.ObjectId;
  provider: "paystack";
  /** Normalized event type, or a bounded raw name when unsupported. */
  eventType: string;
  reference?: string;
  tenantId?: mongoose.Types.ObjectId;
  outcome: WebhookOutcome;
  createdAt: Date;
}

/**
 * Minimal, TTL-bounded record of a verified webhook delivery. Deliberately
 * stores no request body, signature, headers, customer details or secrets.
 */
const WebhookEventSchema = new Schema<IWebhookEvent>(
  {
    provider: {
      type: String,
      enum: ["paystack"],
      default: "paystack",
      required: true,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    reference: { type: String, trim: true, maxlength: 100 },
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant" },
    outcome: {
      type: String,
      enum: [...WEBHOOK_OUTCOMES],
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    strict: true,
  },
);

WebhookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });
WebhookEventSchema.index({ outcome: 1, createdAt: -1 });
WebhookEventSchema.index({ tenantId: 1, createdAt: -1 });
WebhookEventSchema.index({ eventType: 1, createdAt: -1 });

const WebhookEvent: Model<IWebhookEvent> =
  (mongoose.models.WebhookEvent as Model<IWebhookEvent> | undefined) ??
  mongoose.model<IWebhookEvent>("WebhookEvent", WebhookEventSchema, "webhook_events");

export { WebhookEvent };
