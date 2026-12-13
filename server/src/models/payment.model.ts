import mongoose, { Document, Schema } from "mongoose";
import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  type PaymentMethod,
  type PaymentStatus,
} from "../types/invoice.js";

export interface IPayment extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  invoiceId: mongoose.Types.ObjectId;
  customerId?: mongoose.Types.ObjectId;
  provider: PaymentMethod;
  reference: string;
  amountKobo: number;
  status: PaymentStatus;
  channel?: string;
  paidAt?: Date;
  /** Lease held by the delivery that is applying this payment. */
  claimToken?: string;
  claimExpiresAt?: Date;
  recordedBy?: mongoose.Types.ObjectId;
  note?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentSchema = new Schema<IPayment>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    invoiceId: { type: Schema.Types.ObjectId, ref: "Invoice", required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer" },
    provider: {
      type: String,
      enum: [...PAYMENT_METHODS],
      required: true,
    },
    reference: { type: String, required: true, unique: true, trim: true },
    amountKobo: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: [...PAYMENT_STATUSES],
      default: "pending",
      required: true,
    },
    channel: { type: String, trim: true },
    paidAt: Date,
    claimToken: { type: String, trim: true },
    claimExpiresAt: Date,
    recordedBy: { type: Schema.Types.ObjectId, ref: "User" },
    note: { type: String, trim: true, maxlength: 280 },
  },
  { timestamps: true },
);

PaymentSchema.index({ invoiceId: 1, createdAt: -1 });
PaymentSchema.index({ tenantId: 1, createdAt: -1 });

const paymentModel =
  mongoose.models.Payment ||
  mongoose.model<IPayment>("Payment", PaymentSchema, "payments");

export default paymentModel;
