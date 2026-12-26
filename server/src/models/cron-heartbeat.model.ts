import mongoose, { Document, Schema, Model } from "mongoose";

export const CRON_JOBS = [
  "email",
  "subscriptions",
  "uploads",
  "low-stock",
  "notifications",
] as const;
export type CronJob = (typeof CRON_JOBS)[number];

export interface ICronHeartbeat extends Document {
  _id: mongoose.Types.ObjectId;
  job: CronJob;
  status: "ok" | "error";
  ranAt: Date;
  durationMs: number;
  summary?: Record<string, number>;
  error?: string;
}

/**
 * One row per scheduled job. The operations screen reads these to show the
 * last run, duration and failure state without querying external systems.
 */
const CronHeartbeatSchema = new Schema<ICronHeartbeat>(
  {
    job: { type: String, enum: [...CRON_JOBS], required: true, unique: true },
    status: { type: String, enum: ["ok", "error"], required: true },
    ranAt: { type: Date, required: true },
    durationMs: { type: Number, required: true, min: 0 },
    summary: { type: Schema.Types.Mixed },
    error: { type: String, maxlength: 200 },
  },
  { timestamps: true, strict: true },
);

const CronHeartbeat: Model<ICronHeartbeat> =
  (mongoose.models.CronHeartbeat as Model<ICronHeartbeat> | undefined) ??
  mongoose.model<ICronHeartbeat>(
    "CronHeartbeat",
    CronHeartbeatSchema,
    "cron_heartbeats",
  );

export default CronHeartbeat;
