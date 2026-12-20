import mongoose, { Document, Schema } from "mongoose";
import {
  INVOICE_STATUSES,
  type InvoiceStatus,
} from "../types/invoice.js";

export interface InvoiceItem {
  productId: mongoose.Types.ObjectId;
  variantKey?: string;
  name: string;
  sku?: string;
  quantity: number;
  catalogueUnitPriceKobo: number;
  unitPriceKobo: number;
  lineTotalKobo: number;
  /** Cost when the invoice was issued; used for real profit per sale. */
  costUnitPriceKobo?: number;
}

export interface InvoiceCustomerSnapshot {
  name: string;
  phone: string;
  email?: string;
}

export const INVOICE_EVENT_TYPES = [
  "sent",
  "payment",
  "paid",
  "reminder",
  "void",
  "link_rotated",
  // A customer's bank took a payment back; the balance is open again.
  "dispute",
  // The trader sent money back on purpose.
  "refund",
  // This bill's remaining balance was moved onto a newer bill, or restored
  // when that newer bill was cancelled.
  "carried",
  "carried_back",
] as const;
export type InvoiceEventType = (typeof INVOICE_EVENT_TYPES)[number];

export interface InvoiceEvent {
  type: InvoiceEventType;
  message: string;
  amountKobo?: number;
  actorId?: mongoose.Types.ObjectId;
  createdAt: Date;
}

export interface InvoiceCarrySource {
  invoiceId: mongoose.Types.ObjectId;
  amountKobo: number;
}

export interface IInvoice extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  customerId?: mongoose.Types.ObjectId;
  customerSnapshot: InvoiceCustomerSnapshot;
  storeId: mongoose.Types.ObjectId;
  number: string;
  tokenHash: string;
  tokenVersion: number;
  items: InvoiceItem[];
  subtotalKobo: number;
  /** Previous balance moved INTO this bill from older open bills. */
  carriedBalanceKobo: number;
  /** Remaining balance moved OUT of this bill onto a newer bill. */
  carriedOutKobo: number;
  /** The bills whose balances were moved into this one, for void reversal. */
  carriedFrom?: InvoiceCarrySource[];
  discountKobo: number;
  totalKobo: number;
  amountPaidKobo: number;
  balanceKobo: number;
  status: InvoiceStatus;
  stockAppliedAt?: Date;
  dueDate?: Date;
  note?: string;
  priceOverriddenBy?: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  sentAt?: Date;
  paidAt?: Date;
  lastReminderAt?: Date;
  reminderWorkflowRunId?: string;
  /** Client-generated key for an offline invoice, so replays are safe. */
  idempotencyKey?: string;
  events: InvoiceEvent[];
  createdAt: Date;
  updatedAt: Date;
}

const invoiceItemSchema = new Schema<InvoiceItem>(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    variantKey: { type: String, trim: true },
    name: { type: String, required: true, trim: true },
    sku: { type: String, trim: true },
    quantity: { type: Number, required: true, min: 1 },
    catalogueUnitPriceKobo: { type: Number, required: true, min: 0 },
    unitPriceKobo: { type: Number, required: true, min: 0 },
    lineTotalKobo: { type: Number, required: true, min: 0 },
    costUnitPriceKobo: { type: Number, min: 0 },
  },
  { _id: false },
);

const invoiceCustomerSnapshotSchema = new Schema<InvoiceCustomerSnapshot>(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
  },
  { _id: false },
);

const invoiceCarrySourceSchema = new Schema<InvoiceCarrySource>(
  {
    invoiceId: {
      type: Schema.Types.ObjectId,
      ref: "Invoice",
      required: true,
    },
    amountKobo: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const invoiceEventSchema = new Schema<InvoiceEvent>(
  {
    type: { type: String, enum: [...INVOICE_EVENT_TYPES], required: true },
    message: { type: String, required: true, trim: true, maxlength: 300 },
    amountKobo: { type: Number, min: 0 },
    actorId: { type: Schema.Types.ObjectId, ref: "User" },
    createdAt: { type: Date, default: Date.now, required: true },
  },
  { _id: false },
);

const InvoiceSchema = new Schema<IInvoice>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer" },
    customerSnapshot: {
      type: invoiceCustomerSnapshotSchema,
      required: true,
    },
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    number: { type: String, required: true, trim: true },
    tokenHash: { type: String, required: true },
    tokenVersion: { type: Number, default: 0, required: true },
    items: { type: [invoiceItemSchema], required: true },
    subtotalKobo: { type: Number, required: true, min: 0 },
    carriedBalanceKobo: { type: Number, default: 0, required: true },
    carriedOutKobo: { type: Number, default: 0, min: 0, required: true },
    carriedFrom: {
      type: [invoiceCarrySourceSchema],
      default: [],
      required: true,
    },
    discountKobo: { type: Number, default: 0, required: true },
    totalKobo: { type: Number, required: true, min: 0 },
    amountPaidKobo: { type: Number, default: 0, required: true },
    balanceKobo: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: [...INVOICE_STATUSES],
      default: "draft",
      required: true,
    },
    stockAppliedAt: Date,
    dueDate: Date,
    note: { type: String, trim: true, maxlength: 500 },
    priceOverriddenBy: { type: Schema.Types.ObjectId, ref: "User" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    sentAt: Date,
    paidAt: Date,
    lastReminderAt: Date,
    reminderWorkflowRunId: String,
    idempotencyKey: { type: String, trim: true },
    events: { type: [invoiceEventSchema], default: [], required: true },
  },
  { timestamps: true },
);

InvoiceSchema.index({ tenantId: 1, createdAt: -1 });
InvoiceSchema.index({ tenantId: 1, customerId: 1, createdAt: -1 });
InvoiceSchema.index({ tenantId: 1, number: 1 }, { unique: true });
InvoiceSchema.index({ tokenHash: 1 }, { unique: true });
// One invoice per client key: an offline invoice replayed after a timeout can
// never deduct stock or bill the customer twice.
InvoiceSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

const invoiceModel =
  mongoose.models.Invoice ||
  mongoose.model<IInvoice>("Invoice", InvoiceSchema, "invoices");

export default invoiceModel;
