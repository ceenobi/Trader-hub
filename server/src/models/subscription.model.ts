import mongoose, { Schema } from "mongoose";
import {
  BILLING_PLAN_IDS,
  SUBSCRIPTION_STATUSES,
  type BillingPlanId,
  type SubscriptionStatus,
} from "../types/subscription.js";

export interface ISubscription extends mongoose.Document {
  tenant: mongoose.Types.ObjectId;
  provider: string;
  planId: BillingPlanId;
  status: SubscriptionStatus;
  providerSubscriptionCode?: string;
  providerCustomerCode?: string;
  currentPeriodEnd?: Date;
  trialStartedAt?: Date;
  trialEndsAt?: Date;
  willRenew: boolean;
  cancelledAt?: Date;
  lastPaymentReference?: string;
  trialWorkflowRunId?: string;
  dunningWorkflowRunId?: string;
}

const SubscriptionSchema = new Schema<ISubscription>(
  {
    tenant: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      unique: true,
    },
    provider: {
      type: String,
      required: true,
    },
    planId: {
      type: String,
      enum: [...BILLING_PLAN_IDS],
      required: true,
    },
    status: {
      type: String,
      enum: [...SUBSCRIPTION_STATUSES],
      required: true,
      default: "pending",
    },
    providerSubscriptionCode: {
      type: String,
      sparse: true,
    },
    providerCustomerCode: String,
    currentPeriodEnd: Date,
    trialStartedAt: Date,
    trialEndsAt: Date,
    willRenew: {
      type: Boolean,
      default: true,
    },
    cancelledAt: Date,
    lastPaymentReference: String,
    trialWorkflowRunId: String,
    dunningWorkflowRunId: String,
  },
  { timestamps: true },
);

SubscriptionSchema.index(
  { provider: 1, providerSubscriptionCode: 1 },
  { unique: true, sparse: true },
);

const existingSubscriptionModel = mongoose.models.Subscription as
  | mongoose.Model<ISubscription>
  | undefined;
const subscriptionModel =
  existingSubscriptionModel ??
  mongoose.model<ISubscription>("Subscription", SubscriptionSchema);

export default subscriptionModel;
