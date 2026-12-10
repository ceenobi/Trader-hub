import mongoose, { Document, Schema } from "mongoose";
import {
  INVITABLE_TENANT_ROLES,
  TENANT_INVITE_STATUSES,
  type InvitableTenantRole,
  type TenantInviteStatus,
} from "../types/tenant.js";

export interface ITenantInvite extends Document {
  _id: mongoose.Types.ObjectId;
  tenant: mongoose.Types.ObjectId;
  email: string;
  role: InvitableTenantRole;
  tokenHash: string;
  invitedBy: mongoose.Types.ObjectId;
  status: TenantInviteStatus;
  expiresAt: Date;
  acceptedAt?: Date;
  acceptedBy?: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const TenantInviteSchema = new Schema<ITenantInvite>(
  {
    tenant: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    role: {
      type: String,
      enum: [...INVITABLE_TENANT_ROLES],
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    invitedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: [...TENANT_INVITE_STATUSES],
      default: "pending",
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    acceptedAt: Date,
    acceptedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true },
);

TenantInviteSchema.index(
  { tenant: 1, email: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "pending" },
  },
);
TenantInviteSchema.index({ tenant: 1, status: 1, createdAt: -1 });
TenantInviteSchema.index({ status: 1, expiresAt: 1 });

const existingTenantInviteModel = mongoose.models.TenantInvite as
  | mongoose.Model<ITenantInvite>
  | undefined;
const tenantInviteModel =
  existingTenantInviteModel ??
  mongoose.model<ITenantInvite>("TenantInvite", TenantInviteSchema);

export default tenantInviteModel;
