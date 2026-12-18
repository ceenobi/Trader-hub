import mongoose, { Document, Schema } from "mongoose";
import {
  PURCHASE_ORDER_STATUSES,
  type PurchaseOrderStatus,
} from "../types/purchase-order.js";

export interface PurchaseOrderItem {
  productId: mongoose.Types.ObjectId;
  variantKey?: string;
  name: string;
  sku?: string;
  quantity: number;
  receivedQuantity: number;
  returnedQuantity: number;
  cancelledQuantity: number;
  unitCostKobo: number;
  lineTotalKobo: number;
}

export interface SupplierSnapshot {
  name: string;
  phone: string;
  email?: string;
}

export interface IPurchaseOrder extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  reference: string;
  supplierId: mongoose.Types.ObjectId;
  /** Kept so an old order still names the supplier after a rename. */
  supplierSnapshot: SupplierSnapshot;
  storeId: mongoose.Types.ObjectId;
  status: PurchaseOrderStatus;
  items: PurchaseOrderItem[];
  subtotalKobo: number;
  note?: string;
  expectedAt?: Date;
  orderedAt?: Date;
  receivedAt?: Date;
  cancelledAt?: Date;
  cancelReason?: string;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseOrderItemSchema = new Schema<PurchaseOrderItem>(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    variantKey: { type: String, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    sku: { type: String, trim: true, maxlength: 120 },
    quantity: { type: Number, required: true, min: 1 },
    receivedQuantity: { type: Number, default: 0, min: 0, required: true },
    returnedQuantity: { type: Number, default: 0, min: 0, required: true },
    cancelledQuantity: { type: Number, default: 0, min: 0, required: true },
    unitCostKobo: { type: Number, required: true, min: 0 },
    lineTotalKobo: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const supplierSnapshotSchema = new Schema<SupplierSnapshot>(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
  },
  { _id: false },
);

const PurchaseOrderSchema = new Schema<IPurchaseOrder>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    reference: { type: String, required: true, trim: true },
    supplierId: {
      type: Schema.Types.ObjectId,
      ref: "Supplier",
      required: true,
    },
    supplierSnapshot: {
      type: supplierSnapshotSchema,
      required: true,
    },
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    status: {
      type: String,
      enum: [...PURCHASE_ORDER_STATUSES],
      default: "draft",
      required: true,
    },
    items: { type: [purchaseOrderItemSchema], required: true },
    subtotalKobo: { type: Number, required: true, min: 0 },
    note: { type: String, trim: true, maxlength: 500 },
    expectedAt: Date,
    orderedAt: Date,
    receivedAt: Date,
    cancelledAt: Date,
    cancelReason: { type: String, trim: true, maxlength: 280 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

PurchaseOrderSchema.index({ tenantId: 1, createdAt: -1 });
PurchaseOrderSchema.index({ tenantId: 1, reference: 1 }, { unique: true });
PurchaseOrderSchema.index({ tenantId: 1, supplierId: 1, createdAt: -1 });
PurchaseOrderSchema.index({ tenantId: 1, status: 1, createdAt: -1 });

const purchaseOrderModel =
  mongoose.models.PurchaseOrder ||
  mongoose.model<IPurchaseOrder>(
    "PurchaseOrder",
    PurchaseOrderSchema,
    "purchase_orders",
  );

export default purchaseOrderModel;
