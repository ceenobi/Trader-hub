import mongoose, { Document, Schema } from "mongoose";
import {
  CATEGORY_TYPES,
  DEFAULT_LEAD_TIME_DAYS,
  DEFAULT_LOW_STOCK_THRESHOLD,
  MAX_LEAD_TIME_DAYS,
  MAX_LOW_STOCK_THRESHOLD,
  STORE_TYPES,
  type CategoryType,
  type StoreType,
} from "../types/store.js";

export { CATEGORY_TYPES, STORE_TYPES } from "../types/store.js";
export type { CategoryType, StoreType } from "../types/store.js";

export interface IStore extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  owner: mongoose.Types.ObjectId;
  businessName: string;
  category: CategoryType[];
  address: string;
  store: {
    shop: StoreType;
    location: string;
    landmark: string;
  };
  lowStockThreshold: number;
  leadTimeDays: number;
  isDefault: boolean;
  logo?: { url: string; publicId: string };
  archivedAt?: Date;
}

const StoreLocationSchema = new Schema<IStore["store"]>(  {
    shop: {
      type: String,
      enum: [...STORE_TYPES],
      required: true,
    },
    location: {
      type: String,
      required: true,
      trim: true,
    },
    landmark: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { _id: false },
);

const StoreLogoSchema = new Schema<NonNullable<IStore["logo"]>>(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const StoreSchema: Schema<IStore> = new Schema(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    businessName: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: [{ type: String, enum: [...CATEGORY_TYPES] }],
      required: true,
    },
    address: {
      type: String,
      required: true,
      trim: true,
    },
    store: {
      type: StoreLocationSchema,
      required: true,
    },
    lowStockThreshold: {
      type: Number,
      default: DEFAULT_LOW_STOCK_THRESHOLD,
      min: 0,
      max: MAX_LOW_STOCK_THRESHOLD,
      required: true,
    },
    leadTimeDays: {
      type: Number,
      default: DEFAULT_LEAD_TIME_DAYS,
      min: 1,
      max: MAX_LEAD_TIME_DAYS,
      required: true,
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    archivedAt: Date,
    logo: { type: StoreLogoSchema },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

StoreSchema.index({ owner: 1, createdAt: -1 });
StoreSchema.index({ tenantId: 1, createdAt: -1 });
// At most one default location per business. The service also clears the old
// flag before setting a new one and retries on this duplicate-key guard.
StoreSchema.index(
  { tenantId: 1 },
  { unique: true, partialFilterExpression: { isDefault: true } },
);

const storeModel =
  mongoose.models.Store || mongoose.model<IStore>("Store", StoreSchema);
export default storeModel;
