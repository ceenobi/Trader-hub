import mongoose, { Document, Schema } from "mongoose";
import {
  PRODUCT_STOCK_CONDITIONS,
  STOCK_TRANSFER_CARRIERS,
  STOCK_TRANSFER_EVENT_TYPES,
  STOCK_TRANSFER_STATUSES,
  type ProductStockCondition,
  type StockTransferCarrier,
  type StockTransferEventType,
  type StockTransferStatus,
} from "../types/product.js";

export interface IStockTransferEvent {
  type: StockTransferEventType;
  at: Date;
  byUserId: mongoose.Types.ObjectId;
  note?: string;
}

export interface IStockTransfer extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  reference: string;
  productId: mongoose.Types.ObjectId;
  variantKey?: string;
  fromStoreId: mongoose.Types.ObjectId;
  toStoreId: mongoose.Types.ObjectId;
  quantity: number;
  condition: ProductStockCondition;
  status: StockTransferStatus;
  requestedBy: mongoose.Types.ObjectId;
  events: IStockTransferEvent[];
  sentAt?: Date;
  expectedArrivalAt?: Date;
  carrier?: StockTransferCarrier;
  courierName?: string;
  courierPhone?: string;
  trackingNumber?: string;
  receivedBy?: mongoose.Types.ObjectId;
  receivedAt?: Date;
  receivedQuantity?: number;
  damagedQuantity?: number;
  shortfallQuantity?: number;
  receiveNote?: string;
  cancelledAt?: Date;
  cancelledBy?: mongoose.Types.ObjectId;
  cancelReason?: string;
}

const StockTransferEventSchema = new Schema<IStockTransferEvent>(
  {
    type: {
      type: String,
      enum: [...STOCK_TRANSFER_EVENT_TYPES],
      required: true,
    },
    at: { type: Date, required: true },
    byUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    note: { type: String, trim: true, maxlength: 280 },
  },
  { _id: false },
);

const StockTransferSchema: Schema<IStockTransfer> = new Schema(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    reference: { type: String, trim: true, required: true },
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    variantKey: { type: String, trim: true },
    fromStoreId: {
      type: Schema.Types.ObjectId,
      ref: "Store",
      required: true,
    },
    toStoreId: {
      type: Schema.Types.ObjectId,
      ref: "Store",
      required: true,
    },
    quantity: { type: Number, required: true, min: 1, max: 1_000_000_000 },
    condition: {
      type: String,
      enum: [...PRODUCT_STOCK_CONDITIONS],
      default: "new",
      required: true,
    },
    status: {
      type: String,
      enum: [...STOCK_TRANSFER_STATUSES],
      default: "requested",
      required: true,
    },
    requestedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    events: { type: [StockTransferEventSchema], default: [] },
    sentAt: Date,
    expectedArrivalAt: Date,
    carrier: { type: String, enum: [...STOCK_TRANSFER_CARRIERS] },
    courierName: { type: String, trim: true, maxlength: 80 },
    courierPhone: { type: String, trim: true, maxlength: 30 },
    trackingNumber: { type: String, trim: true, maxlength: 80 },
    receivedBy: { type: Schema.Types.ObjectId, ref: "User" },
    receivedAt: Date,
    receivedQuantity: { type: Number, min: 0 },
    damagedQuantity: { type: Number, min: 0 },
    shortfallQuantity: { type: Number, min: 0 },
    receiveNote: { type: String, trim: true, maxlength: 280 },
    cancelledAt: Date,
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User" },
    cancelReason: { type: String, trim: true, maxlength: 280 },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } },
);

StockTransferSchema.index({ tenantId: 1, createdAt: -1 });
StockTransferSchema.index({ tenantId: 1, status: 1 });
StockTransferSchema.index(
  { tenantId: 1, reference: 1 },
  { unique: true, partialFilterExpression: { reference: { $exists: true } } },
);

const stockTransferModel =
  mongoose.models.StockTransfer ||
  mongoose.model<IStockTransfer>("StockTransfer", StockTransferSchema);
export default stockTransferModel;
