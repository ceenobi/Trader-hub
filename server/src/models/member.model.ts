import mongoose, { type Document } from "mongoose";
import type { TenantRole } from "../types/tenant.js";

/**
 * Better Auth's `member` collection: one row per user per business. The row is
 * the source of truth for a user's role, replacing User.tenantRole.
 *
 * The reference fields are ObjectIds on disk (Better Auth's Mongo adapter
 * converts reference fields on write), so queries must use ObjectIds too.
 */
export interface IMember extends Document {
  _id: mongoose.Types.ObjectId;
  organizationId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  role: TenantRole;
  status: "active" | "removed";
  removedAt?: Date;
  /**
   * Locations this member may access. Missing on legacy rows (treated as all
   * locations); owners are always unrestricted and ignore this field.
   */
  storeIds?: mongoose.Types.ObjectId[];
  createdAt: Date;
}

const MemberSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    role: { type: String, required: true },
    status: { type: String, default: "active" },
    removedAt: Date,
    storeIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Store" }], default: undefined },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: "member", strict: false },
);

// No indexes declared here: Better Auth owns this collection and creates its
// own (member_userId_idx, member_organizationId_idx). A second index on the
// same key with a different name is an error in MongoDB, and the background
// build could lock the collection against Better Auth's transactions.

const memberModel: mongoose.Model<IMember> =
  (mongoose.models.Member as mongoose.Model<IMember> | undefined) ??
  mongoose.model<IMember>("Member", MemberSchema);

export default memberModel;
