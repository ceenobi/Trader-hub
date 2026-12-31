import mongoose, { Document, Schema } from "mongoose";

export interface ITenant extends Document {
  _id: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  name: string;
  owner: mongoose.Types.ObjectId;
  isActive: boolean;
  transferSequence: number;
  invoiceSequence: number;
  purchaseOrderSequence: number;
  payoutAccount?: {
    bankName: string;
    bankCode?: string;
    accountNumber: string;
    accountName: string;
  };
  /** Paystack settlement subaccount for this business's payout bank. */
  paystackSubaccountCode?: string;
  /**
   * Set when repeated lost chargebacks stop this trader taking online
   * payments. Bank transfer keeps working; see chargeback.service.ts.
   */
  paymentsSuspendedAt?: Date;
  paymentsSuspendedReason?: string;
  /** Lifetime count of lost chargebacks, for support. */
  lostChargebackCount: number;
  /**
   * Lifetime successful online collections (invoice Paystack payments), in
   * kobo. Refunds and chargebacks never reduce it; this drives the KYC
   * threshold and online-checkout cap.
   */
  onlineCollectionsKobo: number;
  /** Verified KYC tier: 0 unverified, 1 Tier 1 verified. Tier 2 deferred. */
  verificationTier: number;
  /** Set once the 80% threshold warning has been claimed for this business. */
  onlineCollectionsWarningSentAt?: Date;
  /** Owner switch for AI order capture; off by default. */
  aiEnabled: boolean;
  /** This month's order-capture usage, for the per-tenant cap. */
  aiUsage?: {
    month?: string;
    count: number;
  };
  /**
   * Tenant suspension: when true, the business cannot sign in, access the app,
   * or use public invoice/statement pages. Admin sets this; sessions are revoked.
   * Distinct from `paymentsSuspendedAt` (which pauses only online payments;
   * bank transfer stays working).
   */
  suspendedAt?: Date;
  suspendedReason?: string;
  suspendedBy?: mongoose.Types.ObjectId;
}

const TenantSchema: Schema<ITenant> = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    invoiceSequence: {
      type: Number,
      default: 0,
      required: true,
    },
    transferSequence: {
      type: Number,
      default: 0,
      min: 0,
    },
    purchaseOrderSequence: {
      type: Number,
      default: 0,
      min: 0,
    },
    payoutAccount: {
      type: new Schema(
        {
          bankName: { type: String, required: true, trim: true, maxlength: 80 },
          bankCode: { type: String, trim: true, maxlength: 10 },
          accountNumber: {
            type: String,
            required: true,
            trim: true,
            match: /^\d{10}$/,
          },
          accountName: { type: String, required: true, trim: true, maxlength: 120 },
        },
        { _id: false },
      ),
      required: false,
    },
    paystackSubaccountCode: {
      type: String,
      trim: true,
      maxlength: 60,
    },
    paymentsSuspendedAt: Date,
    paymentsSuspendedReason: { type: String, trim: true, maxlength: 300 },
    suspendedAt: Date,
    suspendedReason: { type: String, trim: true, maxlength: 300 },
    suspendedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    lostChargebackCount: { type: Number, default: 0, min: 0, required: true },
    onlineCollectionsKobo: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    verificationTier: {
      type: Number,
      enum: [0, 1],
      default: 0,
      required: true,
    },
    onlineCollectionsWarningSentAt: Date,
    aiEnabled: { type: Boolean, default: false, required: true },
    aiUsage: {
      month: { type: String, trim: true, maxlength: 7 },
      count: { type: Number, min: 0, default: 0 },
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

TenantSchema.index({ createdAt: -1 });
TenantSchema.index({ suspendedAt: 1 });

const existingTenantModel = mongoose.models.Tenant as
  | mongoose.Model<ITenant>
  | undefined;
const tenantModel =
  existingTenantModel ?? mongoose.model<ITenant>("Tenant", TenantSchema);

export default tenantModel;
