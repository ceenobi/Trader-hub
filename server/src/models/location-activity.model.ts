import mongoose, { Document, Schema } from "mongoose";

export const LOCATION_ACTIVITY_TYPES = [
  "adjustment",
  "stocktake",
  "archive",
  "restore",
  "default",
  "threshold",
  "location_update",
  "transfer_out",
  "transfer_in",
  "receipt",
  "supplier_return",
] as const;
export type LocationActivityType = (typeof LOCATION_ACTIVITY_TYPES)[number];

export interface ILocationActivity extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  storeId: mongoose.Types.ObjectId;
  actorId?: mongoose.Types.ObjectId;
  type: LocationActivityType;
  message: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

const LocationActivitySchema = new Schema<ILocationActivity>(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", required: true },
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User" },
    type: {
      type: String,
      enum: [...LOCATION_ACTIVITY_TYPES],
      required: true,
    },
    message: { type: String, required: true, trim: true, maxlength: 300 },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

LocationActivitySchema.index({ tenantId: 1, storeId: 1, createdAt: -1 });

const LocationActivity =
  mongoose.models.LocationActivity ||
  mongoose.model<ILocationActivity>(
    "LocationActivity",
    LocationActivitySchema,
    "location_activities",
  );

export default LocationActivity;
