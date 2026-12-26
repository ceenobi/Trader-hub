import mongoose, { Schema } from "mongoose";
import {
  BILLING_PLAN_IDS,
  type BillingPlanId,
  type SubscriptionCheckoutStatus,
} from "../types/subscription.js";

export interface ISubscriptionPayment extends mongoose.Document {
  createdAt: Date;
  updatedAt: Date;
  tenant: mongoose.Types.ObjectId;
  user?: mongoose.Types.ObjectId;
  planId: BillingPlanId;
  provider: string;
  reference: string;
  amount: number;
  currency: "NGN";
  status: SubscriptionCheckoutStatus;
  authorizationUrl?: string;
  initializationAttemptAt?: Date;
  verificationAttemptAt?: Date;
  paidAt?: Date;
  periodEnd?: Date;
}

const SubscriptionPaymentSchema = new Schema<ISubscriptionPayment>(
  {
    tenant: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    planId: {
      type: String,
      enum: [...BILLING_PLAN_IDS],
      required: true,
    },
    provider: {
      type: String,
      required: true,
    },
    reference: {
      type: String,
      required: true,
      unique: true,
    },
    amount: {
      type: Number,
      required: true,
    },
    currency: {
      type: String,
      enum: ["NGN"],
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "succeeded", "failed"],
      default: "pending",
      required: true,
    },
    authorizationUrl: String,
    initializationAttemptAt: Date,
    verificationAttemptAt: Date,
    paidAt: Date,
    periodEnd: Date,
  },
  { timestamps: true },
);

SubscriptionPaymentSchema.index(
  { tenant: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "pending" },
  },
);
SubscriptionPaymentSchema.index({ tenant: 1, createdAt: -1 });

const existingSubscriptionPaymentModel = mongoose.models
  .SubscriptionPayment as mongoose.Model<ISubscriptionPayment> | undefined;
const subscriptionPaymentModel =
  existingSubscriptionPaymentModel ??
  mongoose.model<ISubscriptionPayment>(
    "SubscriptionPayment",
    SubscriptionPaymentSchema,
  );

export default subscriptionPaymentModel;
