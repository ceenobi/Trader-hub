import mongoose, { Document, Schema, Model } from "mongoose";

export interface IWebhookEvent extends Document {
  provider: string;
  eventType: string;
  reference?: string;
  payloadSummary?: string; // normalized event only — no secrets/card data
  outcome: "applied" | "ignored" | "mismatch" | "duplicate" | "error";
  tenantId?: mongoose.Types.ObjectId;
  error?: string;
  receivedAt: Date;
  processedAt?: Date;
}

/**
 * Minimal webhook event capture.
 * - Stores a normalized summary (no secrets, no card data).
 * - TTL of 90 days is set via Mongo collection TTL index.
 * - Outcome is one of: applied, ignored, mismatch, duplicate, error.
 * - Optional tenantId links the event to a business; platform-wide events have tenantId: null.
 * - A unique dedupe key (provider:reference) prevents exact duplicate rows.
 */
const WebhookEventSchema = new Schema<IWebhookEvent>(
  {
    provider: { type: String, required: true },
    eventType: { type: String, required: true },
    reference: { type: String, sparse: true },
    payloadSummary: { type: String }, // JSON-stringified normalized event, stripped of secrets
    outcome: {
      type: String,
      enum: ["applied", "ignored", "mismatch", "duplicate", "error"],
      required: true,
    },
    tenantId: { type: Schema.Types.ObjectId, default: null },
    error: { type: String },
    receivedAt: { type: Date, default: Date.now },
    processedAt: { type: Date },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } },
);

// Dedupe index so the same event (provider + reference) cannot write twice.
WebhookEventSchema.index({ provider: 1, reference: 1 }, { unique: true, sparse: true });

// TTL: Mongo drops rows older than 90 days automatically.
WebhookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

const WebhookEvent: Model<IWebhookEvent> =
  mongoose.models.WebhookEvent || mongoose.model<IWebhookEvent>("WebhookEvent", WebhookEventSchema);

export { WebhookEvent };
