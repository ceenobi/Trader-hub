import { Types } from "mongoose";
import logger from "../config/logger.js";
import LocationActivity, {
  type LocationActivityType,
} from "../models/location-activity.model.js";

type LogLocationActivityInput = {
  tenantId: string | Types.ObjectId;
  storeId: string | Types.ObjectId;
  actorId?: string;
  type: LocationActivityType;
  message: string;
  metadata?: Record<string, unknown>;
};

/**
 * Best-effort audit trail. A logging failure must never break the stock
 * operation it describes, so errors are only reported to the logger.
 */
export const logLocationActivity = async (
  input: LogLocationActivityInput,
): Promise<void> => {
  try {
    await LocationActivity.create({
      tenantId: new Types.ObjectId(input.tenantId.toString()),
      storeId: new Types.ObjectId(input.storeId.toString()),
      ...(input.actorId && {
        actorId: new Types.ObjectId(input.actorId),
      }),
      type: input.type,
      message: input.message,
      ...(input.metadata && { metadata: input.metadata }),
    });
  } catch (error) {
    logger.warn({ err: error }, "Location activity could not be recorded");
  }
};

export const listStoreActivityService = async (
  tenantId: string,
  storeId: string,
  limit = 30,
) => {
  const activities = await LocationActivity.find({
    tenantId: new Types.ObjectId(tenantId),
    storeId: new Types.ObjectId(storeId),
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  return activities.map((activity) => ({
    _id: activity._id.toString(),
    type: activity.type,
    message: activity.message,
    metadata: activity.metadata ?? null,
    createdAt: activity.createdAt,
  }));
};
