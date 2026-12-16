import mongoose, { type Document } from "mongoose";

/**
 * Better Auth's `session` collection, used for cleanup and revocation.
 * `userId` is an ObjectId reference; `activeOrganizationId` is a plain string.
 */
export interface IAuthSession extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  token: string;
  expiresAt: Date;
  activeOrganizationId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AuthSessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    token: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    activeOrganizationId: String,
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { collection: "session", strict: false },
);

// No index declared here: Better Auth owns this collection and creates its own
// (session_userId_idx). A second index on the same key with a different name is
// an error in MongoDB, and the background build can lock the collection against
// Better Auth's transactions.

const authSessionModel: mongoose.Model<IAuthSession> =
  (mongoose.models.AuthSession as mongoose.Model<IAuthSession> | undefined) ??
  mongoose.model<IAuthSession>("AuthSession", AuthSessionSchema);

export default authSessionModel;
