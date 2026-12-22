import mongoose, { Document, Schema } from "mongoose";
import {
  AUDIT_ACTIONS,
  AUDIT_ACTOR_ROLES,
  AUDIT_RETENTION_SECONDS,
  type AuditAction,
  type AuditActorRole,
  type AuditMetadata,
} from "../types/audit.js";

/**
 * Append-only record of who did what, from where. Written through
 * `recordAudit` (services/audit.service.ts), which must never fail the action
 * it describes. Rows are removed only by the retention TTL or when the whole
 * tenant is deleted - never edited.
 *
 * Deliberately holds no request bodies, tokens, passwords or customer text:
 * `summary` is a sentence we build, and `metadata` is limited to primitives by
 * `sanitizeMetadata`.
 */
export interface IAuditLog extends Document {
  _id: mongoose.Types.ObjectId;
  /** Null for platform events and for auth events before a tenant is known. */
  tenantId?: mongoose.Types.ObjectId | null;
  /** Null when the actor is the platform itself (cron, webhook). */
  actorId?: mongoose.Types.ObjectId | null;
  /** Location the action belongs to. Absent for tenant-wide actions. */
  storeId?: mongoose.Types.ObjectId | null;
  actorRole: AuditActorRole;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  summary: string;
  metadata?: AuditMetadata;
  ip?: string;
  userAgent?: string;
  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", default: null },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    storeId: { type: Schema.Types.ObjectId, ref: "Store", default: null },
    actorRole: {
      type: String,
      enum: [...AUDIT_ACTOR_ROLES],
      required: true,
    },
    action: { type: String, enum: [...AUDIT_ACTIONS], required: true },
    targetType: { type: String, trim: true, maxlength: 40 },
    targetId: { type: String, trim: true, maxlength: 64 },
    summary: { type: String, required: true, trim: true, maxlength: 200 },
    metadata: { type: Schema.Types.Mixed },
    ip: { type: String, trim: true, maxlength: 60 },
    userAgent: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// The read path is always "this tenant, newest first".
AuditLogSchema.index({ tenantId: 1, createdAt: -1 });
AuditLogSchema.index({ tenantId: 1, storeId: 1, createdAt: -1 });
// "What has this person done", for a disputed role change or a departed staffer.
AuditLogSchema.index({ actorId: 1, createdAt: -1 });
// Filtering by action across one tenant.
AuditLogSchema.index({ action: 1, createdAt: -1 });
// Retention. Mongo drops rows once createdAt is older than the window.
AuditLogSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: AUDIT_RETENTION_SECONDS },
);

const AuditLog =
  mongoose.models.AuditLog ||
  mongoose.model<IAuditLog>("AuditLog", AuditLogSchema, "audit_logs");

export default AuditLog;
