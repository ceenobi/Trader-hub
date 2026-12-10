import mongoose, { Document, Schema } from "mongoose";
import { USER_ROLES, UserRole } from "../types/auth.js";
import {
  TENANT_MEMBERSHIP_STATUSES,
  TENANT_ROLES,
  type TenantMembershipStatus,
  type TenantRole,
} from "../types/tenant.js";

export interface IUser extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
  password: string;
  phone: string;
  emailVerified: boolean;
  role: UserRole;
  isSuspended?: boolean;
  lastLoginAt?: Date;
  failedLoginAttempts: number;
  lockoutUntil?: Date;
  otp?: {
    code: string;
    expiresAt: Date;
    attempts: number;
  };
  otpLastSentAt?: Date;
  accountNoticeSentAt?: Date;
  passwordChangedAt?: Date;
  resetPasswordToken?: string;
  resetPasswordExpiresAt?: Date;
  isOnboarded?: boolean;
  tenantId: mongoose.Types.ObjectId;
  tenantRole: TenantRole;
  membershipStatus: TenantMembershipStatus;
}

const UserSchema: Schema<IUser> = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
      minlength: 6,
      select: false,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    otp: {
      code: { type: String },
      expiresAt: { type: Date },
      attempts: { type: Number, default: 0 },
    },
    otpLastSentAt: { type: Date },
    accountNoticeSentAt: { type: Date },
    passwordChangedAt: { type: Date },
    resetPasswordToken: { type: String },
    resetPasswordExpiresAt: { type: Date },
    role: {
      type: String,
      enum: [...USER_ROLES],
      default: "user",
    },
    isSuspended: { type: Boolean, default: false },
    lastLoginAt: { type: Date },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockoutUntil: {
      type: Date,
    },
    isOnboarded: {
      type: Boolean,
      default: false,
    },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    tenantRole: {
      type: String,
      enum: [...TENANT_ROLES],
      required: true,
    },
    membershipStatus: {
      type: String,
      enum: [...TENANT_MEMBERSHIP_STATUSES],
      default: "active",
      required: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

UserSchema.index({ role: 1 });
UserSchema.index({ emailVerified: 1, createdAt: 1 });
UserSchema.index({ resetPasswordToken: 1 });
UserSchema.index({ tenantId: 1, tenantRole: 1 });
UserSchema.index({ tenantId: 1, membershipStatus: 1 });

const userModel =
  mongoose.models.User || mongoose.model<IUser>("User", UserSchema);
export default userModel;
