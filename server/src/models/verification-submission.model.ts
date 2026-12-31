import mongoose, { type Document, type Types } from "mongoose";
import {
  VERIFICATION_FAILURE_REASONS,
  VERIFICATION_ID_TYPES,
  VERIFICATION_STATUSES,
  type VerificationFailureReason,
  type VerificationIdType,
  type VerificationStatus,
} from "../libs/kyc.js";

/**
 * One Tier 1 identity-verification submission. Never stores the raw BVN/NIN,
 * provider records, photos, names or dates of birth: only the decision, a
 * provider reference and the masked last four digits.
 */
export interface IVerificationSubmission extends Document {
  _id: Types.ObjectId;
  tenantId: Types.ObjectId;
  ownerId: Types.ObjectId;
  idType: VerificationIdType;
  idLast4: string;
  status: VerificationStatus;
  /** True while the submission is pending or waiting for manual review. */
  active: boolean;
  failureReason?: VerificationFailureReason;
  provider: string;
  providerReference?: string;
  submittedAt: Date;
  failedAt?: Date;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  reviewerRole?: "admin" | "super_admin";
  reviewReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const VerificationSubmissionSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    idType: {
      type: String,
      enum: [...VERIFICATION_ID_TYPES],
      required: true,
    },
    idLast4: {
      type: String,
      match: /^\d{4}$/,
      required: true,
    },
    status: {
      type: String,
      enum: [...VERIFICATION_STATUSES],
      required: true,
    },
    active: { type: Boolean, default: true, required: true },
    failureReason: {
      type: String,
      enum: [...VERIFICATION_FAILURE_REASONS],
    },
    provider: {
      type: String,
      trim: true,
      default: "prembly",
      required: true,
    },
    providerReference: { type: String, trim: true, maxlength: 120 },
    submittedAt: { type: Date, default: Date.now, required: true },
    failedAt: Date,
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: Date,
    reviewerRole: {
      type: String,
      enum: ["admin", "super_admin"],
    },
    reviewReason: { type: String, trim: true, maxlength: 300 },
  },
  {
    collection: "verification_submissions",
    timestamps: true,
  },
);

VerificationSubmissionSchema.index({ tenantId: 1, createdAt: -1 });
VerificationSubmissionSchema.index({ status: 1, createdAt: -1 });
VerificationSubmissionSchema.index({ tenantId: 1, status: 1, failedAt: -1 });
// At most one submission can be pending or waiting for review per business.
VerificationSubmissionSchema.index(
  { tenantId: 1 },
  {
    unique: true,
    partialFilterExpression: { active: true },
  },
);

const existingModel = mongoose.models
  .VerificationSubmission as mongoose.Model<IVerificationSubmission> | undefined;

const verificationSubmissionModel =
  existingModel ??
  mongoose.model<IVerificationSubmission>(
    "VerificationSubmission",
    VerificationSubmissionSchema,
  );

export default verificationSubmissionModel;
