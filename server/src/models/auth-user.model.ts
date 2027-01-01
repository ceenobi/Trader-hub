import mongoose, { type Document } from "mongoose";
import type { UserRole } from "../types/auth.js";

/**
 * A view of Better Auth's `user` collection for the rest of the app. Better
 * Auth owns writes to this collection; Mongoose only reads and updates the
 * fields we own (profile flags, suspension, last login).
 */
export interface IAuthUser extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string;
  phone?: string;
  role: UserRole;
  isOnboarded?: boolean;
  isSuspended?: boolean;
  lastLoginAt?: Date;
  twoFactorEnabled?: boolean;
  betaAgreementVersion?: string;
  betaAgreementAcceptedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AuthUserSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    // Not `unique: true`: Better Auth owns this collection and already has a
    // unique index on email (`user_email_uidx`). Declaring it again made
    // Mongoose build a second index named `email_1` in the background, which
    // failed with "Index already exists with a different name" - and while it
    // was building, it could lock the collection against Better Auth's
    // sign-up transaction (an intermittent LockTimeout in CI).
    email: { type: String, required: true, trim: true },
    emailVerified: { type: Boolean, default: false },
    image: String,
    phone: { type: String, trim: true },
    role: { type: String, default: "user" },
    isOnboarded: { type: Boolean, default: false },
    isSuspended: { type: Boolean, default: false },
    lastLoginAt: Date,
    twoFactorEnabled: Boolean,
    betaAgreementVersion: String,
    betaAgreementAcceptedAt: Date,
  },
  {
    collection: "user",
    strict: false,
    timestamps: true,
  },
);

const authUserModel: mongoose.Model<IAuthUser> =
  (mongoose.models.AuthUser as mongoose.Model<IAuthUser> | undefined) ??
  mongoose.model<IAuthUser>("AuthUser", AuthUserSchema);

export default authUserModel;
