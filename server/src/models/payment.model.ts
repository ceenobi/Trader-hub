import mongoose, { Document, Schema } from "mongoose";
import {
  DISPUTE_OUTCOMES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  REFUND_METHODS,
  type PaymentAllocation,
  type PaymentDispute,
  type PaymentMethod,
  type PaymentRefund,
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
  /** Invoices this payment paid, so a chargeback can be reversed exactly. */
  allocations: PaymentAllocation[];
  /** Present once a customer disputes this payment. */
  dispute?: PaymentDispute;
  /** Running total the trader has sent back, in kobo. */
  refundedKobo: number;
  /** Audit trail; refundedKobo is the sum of these. */
  refunds: PaymentRefund[];
  /** Lease held by the delivery that is applying this payment. */
  claimToken?: string;
  claimExpiresAt?: Date;
  /** Client-generated key for a saved offline payment, so replays are safe. */
  idempotencyKey?: string;
  recordedBy?: mongoose.Types.ObjectId;
  note?: string;
  createdAt: Date;
  updatedAt: Date;
}

const paymentAllocationSchema = new Schema<PaymentAllocation>(
  {
    invoiceId: { type: String, required: true, trim: true },
    amountKobo: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const paymentDisputeSchema = new Schema<PaymentDispute>(
  {
    disputeId: { type: String, required: true, trim: true },
    status: { type: String, required: true, trim: true },
    resolution: { type: String, trim: true },
    outcome: {
      type: String,
      enum: [...DISPUTE_OUTCOMES],
      default: "pending",
      required: true,
    },
    reason: { type: String, trim: true, maxlength: 300 },
    amountKobo: { type: Number, required: true, min: 0 },
    refundAmountKobo: { type: Number, min: 0 },
    openedAt: { type: Date, required: true },
    remindedAt: Date,
    resolvedAt: Date,
  },
  { _id: false },
);

const paymentRefundSchema = new Schema<PaymentRefund>(
  {
    amountKobo: { type: Number, required: true, min: 1 },
    method: {
      type: String,
      enum: [...REFUND_METHODS],
      required: true,
    },
    note: { type: String, trim: true, maxlength: 280 },
    recordedBy: { type: String, trim: true },
    createdAt: { type: Date, default: Date.now, required: true },
  },
  { _id: false },
);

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
    allocations: {
      type: [paymentAllocationSchema],
      default: [],
      required: true,
    },
    dispute: { type: paymentDisputeSchema, required: false },
    refundedKobo: { type: Number, default: 0, min: 0, required: true },
    refunds: { type: [paymentRefundSchema], default: [], required: true },
    claimToken: { type: String, trim: true },
    claimExpiresAt: Date,
    idempotencyKey: { type: String, trim: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: "User" },
    note: { type: String, trim: true, maxlength: 280 },
  },
  { timestamps: true },
);

PaymentSchema.index({ invoiceId: 1, createdAt: -1 });
PaymentSchema.index({ tenantId: 1, createdAt: -1 });
// One payment per client key: an offline payment replayed after a timeout can
// never charge the same customer twice.
PaymentSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
// Chargeback lookups: one dispute per provider id, and the window count that
// decides whether a trader keeps online payments.
PaymentSchema.index({ "dispute.disputeId": 1 }, { sparse: true });
PaymentSchema.index({
  tenantId: 1,
  "dispute.outcome": 1,
  "dispute.resolvedAt": -1,
});

const paymentModel =
  mongoose.models.Payment ||
  mongoose.model<IPayment>("Payment", PaymentSchema, "payments");

export default paymentModel;
