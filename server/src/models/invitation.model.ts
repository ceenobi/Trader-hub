import mongoose, { type Document } from "mongoose";

/**
 * Better Auth's `invitation` collection (team invites). Reference fields are
 * ObjectIds on disk; `tokenHash` is our own extra field for the emailed link.
 */
export interface IInvitation extends Document {
  _id: mongoose.Types.ObjectId;
  organizationId: mongoose.Types.ObjectId;
  email: string;
  role: "manager" | "staff";
  status: "pending" | "accepted" | "rejected" | "canceled";
  expiresAt: Date;
  inviterId: mongoose.Types.ObjectId;
  tokenHash?: string;
  acceptedAt?: Date;
  betaAgreementVersion?: string;
  betaAgreementAcceptedAt?: Date;
  /** Locations the invited person will be scoped to once they accept. */
  storeIds?: mongoose.Types.ObjectId[];
  createdAt: Date;
}

const InvitationSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    role: { type: String, required: true },
    status: { type: String, default: "pending" },
    expiresAt: { type: Date, required: true },
    inviterId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // Extra field on top of Better Auth's invitation schema: the hashed token
    // in the emailed link, so old links stay opaque in the database.
    tokenHash: { type: String, index: true },
    acceptedAt: Date,
    betaAgreementVersion: String,
    betaAgreementAcceptedAt: Date,
    storeIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Store" }], default: [] },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: "invitation", strict: false },
);

InvitationSchema.index({ organizationId: 1, email: 1, status: 1 });
InvitationSchema.index({ status: 1, expiresAt: 1 });

const invitationModel: mongoose.Model<IInvitation> =
  (mongoose.models.Invitation as mongoose.Model<IInvitation> | undefined) ??
  mongoose.model<IInvitation>("Invitation", InvitationSchema);

export default invitationModel;
