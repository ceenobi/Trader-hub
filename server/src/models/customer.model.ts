import mongoose, { Document, Schema } from "mongoose";
import {
  CUSTOMER_PRICE_PROFILES,
  type CustomerPriceProfile,
} from "../types/customer.js";

export interface ICustomer extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  name: string;
  phone: string;
  email?: string;
  notes?: string;
  priceProfile: CustomerPriceProfile;
  creditLimitKobo?: number | null;
  creditBalanceKobo: number;
  /** Bumping this revokes every previously shared statement link. */
  statementTokenVersion: number;
  isActive: boolean;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CustomerSchema = new Schema<ICustomer>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    notes: { type: String, trim: true, maxlength: 500 },
    priceProfile: {
      type: String,
      enum: [...CUSTOMER_PRICE_PROFILES],
      default: "retail",
      required: true,
    },
    creditLimitKobo: { type: Number, min: 0, max: 1_000_000_000_000 },
    creditBalanceKobo: { type: Number, min: 0, default: 0, required: true },
    statementTokenVersion: { type: Number, default: 0, min: 0, required: true },
    isActive: { type: Boolean, default: true, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

CustomerSchema.index({ tenantId: 1, phone: 1 });
CustomerSchema.index({ tenantId: 1, name: 1 });

const customerModel =
  mongoose.models.Customer ||
  mongoose.model<ICustomer>("Customer", CustomerSchema, "customers");

export default customerModel;
