import mongoose, { Document, Schema } from "mongoose";

export interface ITenant extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  owner: mongoose.Types.ObjectId;
  isActive: boolean;
  transferSequence: number;
  invoiceSequence: number;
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
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

TenantSchema.index({ createdAt: -1 });

const existingTenantModel = mongoose.models.Tenant as
  | mongoose.Model<ITenant>
  | undefined;
const tenantModel =
  existingTenantModel ?? mongoose.model<ITenant>("Tenant", TenantSchema);

export default tenantModel;
