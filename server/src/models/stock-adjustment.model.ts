import mongoose, { Document, Schema } from "mongoose";
import {
  STOCK_ADJUSTMENT_REASONS,
  type StockAdjustmentReason,
} from "../types/product.js";

export { STOCK_ADJUSTMENT_REASONS } from "../types/product.js";
export type { StockAdjustmentReason } from "../types/product.js";

export interface IStockAdjustment extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  storeId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  variantKey?: string;
  reason: StockAdjustmentReason;
  previousQuantity: number;
  newQuantity: number;
  delta: number;
  note?: string;
  adjustedBy: mongoose.Types.ObjectId;
  createdAt: Date;
}

const StockAdjustmentSchema = new Schema<IStockAdjustment>(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", required: true },
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    variantKey: { type: String, trim: true },
    reason: {
      type: String,
      enum: [...STOCK_ADJUSTMENT_REASONS],
      required: true,
    },
    previousQuantity: { type: Number, required: true, min: 0 },
    newQuantity: { type: Number, required: true, min: 0 },
    delta: { type: Number, required: true },
    note: { type: String, trim: true, maxlength: 280 },
    adjustedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

StockAdjustmentSchema.index({ tenantId: 1, storeId: 1, createdAt: -1 });
StockAdjustmentSchema.index({ tenantId: 1, productId: 1, createdAt: -1 });

const StockAdjustment =
  mongoose.models.StockAdjustment ||
  mongoose.model<IStockAdjustment>(
    "StockAdjustment",
    StockAdjustmentSchema,
    "stock_adjustments",
  );

export default StockAdjustment;
