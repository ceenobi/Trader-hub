import { Types } from "mongoose";
import type { z } from "zod";
import productModel from "../models/product.model.js";
import stockTransferModel from "../models/stock-transfer.model.js";
import storeModel, { type IStore } from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import memberModel from "../models/member.model.js";
import invitationModel from "../models/invitation.model.js";
import {
  isStoreInScope,
  storeAccessDenied,
  type StoreScope,
} from "../libs/store-scope.js";
import type {
  createStoreSchema,
  updateStoreSchema,
} from "../libs/validations.js";
import { logLocationActivity } from "./location-activity.service.js";
import { recordAudit } from "./audit.service.js";
import { bumpListGeneration } from "../libs/cache.js";
import { DEFAULT_LEAD_TIME_DAYS } from "../types/store.js";

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

export const listTenantStoresService = async (
  tenantId: string,
  archived = false,
  scope: StoreScope = null,
) => {
  const filter: Record<string, unknown> = {
    tenantId: new Types.ObjectId(tenantId),
    archivedAt: archived ? { $exists: true } : { $exists: false },
  };
  if (scope !== null) {
    filter._id = {
      $in: scope
        .filter((id) => Types.ObjectId.isValid(id))
        .map((id) => new Types.ObjectId(id)),
    };
  }
  const stores = await storeModel
    .find(filter)
    .select("_id businessName category address store lowStockThreshold leadTimeDays isDefault archivedAt logo createdAt")
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  // Older tenants predate the flag: the oldest active location is the
  // effective default until an owner explicitly chooses one.
  const defaultId = stores.find((store) => store.isDefault)?._id ?? stores[0]?._id;

  return stores
    .map((store) => ({
      _id: store._id.toString(),
      businessName: store.businessName,
      category: store.category,
      address: store.address,
      store: store.store,
      lowStockThreshold: store.lowStockThreshold,
      leadTimeDays: store.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS,
      logo: store.logo ?? null,
      isDefault: !archived && store._id.equals(defaultId ?? store._id),
      archivedAt: store.archivedAt ?? null,
      createdAt: store.createdAt,
    }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
};

export const setDefaultStoreService = async (
  tenantId: string,
  storeId: string,
  actorId?: string,
): Promise<UpdateStoreResult> => {
  if (!Types.ObjectId.isValid(storeId)) {
    return { success: false, status: 400, message: "Invalid location." };
  }

  const objectId = new Types.ObjectId(storeId);
  const tenantObjectId = new Types.ObjectId(tenantId);

  const store = await storeModel.findOne({
    _id: objectId,
    tenantId: tenantObjectId,
  });
  if (!store) {
    return { success: false, status: 404, message: "Location not found." };
  }

  // Clear the old flag first, then set the new one. The partial unique index on
  // {tenantId, isDefault:true} guarantees a single winner if two requests
  // interleave; the loser re-clears and retries once.
  const clearOtherDefaults = () =>
    storeModel.updateMany(
      { tenantId: tenantObjectId, isDefault: true, _id: { $ne: objectId } },
      { $set: { isDefault: false } },
    );

  await clearOtherDefaults();
  store.isDefault = true;
  try {
    await store.save();
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    await clearOtherDefaults();
    await storeModel.updateOne(
      { _id: objectId, tenantId: tenantObjectId },
      { $set: { isDefault: true } },
    );
  }

  await logLocationActivity({
    tenantId,
    storeId,
    actorId,
    type: "default",
    message: `${store.store.location} was set as the default location`,
  });
  await bumpListGeneration("stores");

  return { success: true, store };
};

export const setStoreArchivedService = async (
  tenantId: string,
  storeId: string,
  archived: boolean,
  actorId?: string,
): Promise<UpdateStoreResult> => {
  if (!Types.ObjectId.isValid(storeId)) {
    return { success: false, status: 400, message: "Invalid location." };
  }

  const objectId = new Types.ObjectId(storeId);
  const tenantObjectId = new Types.ObjectId(tenantId);
  const store = await storeModel.findOne({
    _id: objectId,
    tenantId: tenantObjectId,
  });
  if (!store) {
    return { success: false, status: 404, message: "Location not found." };
  }

  const alreadyArchived = Boolean(store.archivedAt);
  if (archived === alreadyArchived) {
    return { success: true, store };
  }

  if (archived) {
    // A location cannot be archived while someone is still assigned to it or
    // a pending invitation points at it; the owner reassigns/revokes first.
    const [assignedMembers, pendingInvites] = await Promise.all([
      memberModel.exists({
        organizationId: tenantObjectId,
        status: "active",
        role: { $ne: "owner" },
        storeIds: objectId,
      }),
      invitationModel.exists({
        organizationId: tenantObjectId,
        status: "pending",
        storeIds: objectId,
      }),
    ]);
    if (assignedMembers || pendingInvites) {
      return {
        success: false,
        status: 409,
        message:
          "Reassign team members and revoke pending invitations for this location before archiving it.",
      };
    }

    const wasDefault = store.isDefault;
    store.isDefault = false;
    store.archivedAt = new Date();
    await store.save();

    if (wasDefault) {
      const next = await storeModel
        .findOne({ tenantId: tenantObjectId, archivedAt: { $exists: false } })
        .sort({ createdAt: 1, _id: 1 });
      if (next) {
        next.isDefault = true;
        try {
          await next.save();
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
        }
      }
    }
  } else {
    await storeModel.updateOne(
      { _id: objectId, tenantId: tenantObjectId },
      { $unset: { archivedAt: 1 } },
    );
    store.archivedAt = undefined;

    const hasDefault = await storeModel.exists({
      tenantId: tenantObjectId,
      archivedAt: { $exists: false },
      isDefault: true,
    });
    if (!hasDefault) {
      store.isDefault = true;
      try {
        await store.save();
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }
  }

  await logLocationActivity({
    tenantId,
    storeId,
    actorId,
    type: archived ? "archive" : "restore",
    message: `${store.store.location} was ${archived ? "archived" : "restored"}`,
  });
  await recordAudit({
    tenantId,
    actorId,
    storeId,
    action: archived ? "store_archived" : "store_restored",
    targetType: "store",
    targetId: storeId,
    summary: `${store.store.location} ${archived ? "archived" : "restored"}`,
  });
  await bumpListGeneration("stores");

  return { success: true, store };
};

export const createStoreService = async (
  tenantId: string,
  ownerId: string,
  actorRole: "owner" | "manager" | "staff",
  input: z.infer<typeof createStoreSchema>,
) => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const store = await storeModel.create({
    ...input,
    tenantId: tenantObjectId,
    owner: new Types.ObjectId(ownerId),
  });

  const storeCount = await storeModel.countDocuments({
    tenantId: tenantObjectId,
    archivedAt: { $exists: false },
  });

  // The first store an owner creates names the business; managers and later
  // stores must not rename the tenant.
  if (storeCount === 1 && actorRole === "owner") {
    await tenantModel.updateOne(
      { _id: tenantObjectId, owner: new Types.ObjectId(ownerId) },
      { $set: { name: input.businessName } },
    );
  }

  // Ensure the business has a default even if two first stores race. The
  // partial unique index makes the loser's save fail cleanly.
  const hasDefault = await storeModel.exists({
    tenantId: tenantObjectId,
    archivedAt: { $exists: false },
    isDefault: true,
  });
  if (!hasDefault) {
    store.isDefault = true;
    try {
      await store.save();
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      store.isDefault = false;
    }
  }

  await bumpListGeneration("stores");

  await recordAudit({
    tenantId,
    actorId: ownerId,
    actorRole,
    storeId: store._id.toString(),
    action: "store_created",
    targetType: "store",
    targetId: store._id.toString(),
    summary: `${store.store.location} opened`,
    metadata: { default: Boolean(store.isDefault) },
  });

  return store;
};

export type UpdateStoreResult =
  | { success: true; store: IStore }
  | { success: false; status: number; message: string };

export type DeleteStoreResult =
  | { success: true }
  | { success: false; status: number; message: string };

export const updateStoreService = async (
  tenantId: string,
  storeId: string,
  input: z.infer<typeof updateStoreSchema>,
  actorId?: string,
  actorScope: StoreScope = null,
): Promise<UpdateStoreResult> => {
  if (!Types.ObjectId.isValid(storeId)) {
    return { success: false, status: 400, message: "Invalid location." };
  }

  if (!isStoreInScope(actorScope, storeId)) {
    return storeAccessDenied();
  }

  const objectId = new Types.ObjectId(storeId);
  const tenantObjectId = new Types.ObjectId(tenantId);
  const previous = await storeModel
    .findOne({ _id: objectId, tenantId: tenantObjectId })
    .select("lowStockThreshold leadTimeDays")
    .lean();

  const store = await storeModel.findOneAndUpdate(
    {
      _id: objectId,
      tenantId: tenantObjectId,
    },
    { $set: input },
    { returnDocument: "after" },
  );
  if (!store) {
    return { success: false, status: 404, message: "Location not found." };
  }

  if (
    previous &&
    input.lowStockThreshold !== undefined &&
    input.lowStockThreshold !== previous.lowStockThreshold
  ) {
    await logLocationActivity({
      tenantId,
      storeId,
      actorId,
      type: "threshold",
      message: `Low-stock threshold for ${store.store.location} changed from ${previous.lowStockThreshold} to ${input.lowStockThreshold}`,
    });
  }

  if (
    previous &&
    input.leadTimeDays !== undefined &&
    input.leadTimeDays !== previous.leadTimeDays
  ) {
    await logLocationActivity({
      tenantId,
      storeId,
      actorId,
      type: "location_update",
      message: `Restock lead time for ${store.store.location} changed from ${previous.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS} to ${input.leadTimeDays} day${input.leadTimeDays === 1 ? "" : "s"}`,
    });
  }

  const changedFields = Object.keys(input);
  if (changedFields.length > 0) {
    await recordAudit({
      tenantId,
      actorId,
      storeId,
      action: "store_settings_changed",
      targetType: "store",
      targetId: storeId,
      summary: `Updated ${store.store.location} settings (${changedFields.join(", ")})`,
      metadata: { fields: changedFields.join(", ") },
    });
  }

  await bumpListGeneration("stores");
  return { success: true, store };
};

export const deleteStoreService = async (
  tenantId: string,
  storeId: string,
): Promise<DeleteStoreResult> => {
  if (!Types.ObjectId.isValid(storeId)) {
    return { success: false, status: 400, message: "Invalid location." };
  }

  const objectId = new Types.ObjectId(storeId);
  const tenantObjectId = new Types.ObjectId(tenantId);
  const store = await storeModel
    .findOne({ _id: objectId, tenantId: tenantObjectId })
    .select("isDefault");
  if (!store) {
    return { success: false, status: 404, message: "Location not found." };
  }

  const [productStock, variantStock, transfers, assignedMembers, pendingInvites] =
    await Promise.all([
      productModel.exists({ "stockByLocation.storeId": objectId }),
      productModel.exists({ "variants.stockByLocation.storeId": objectId }),
      stockTransferModel.exists({
        $or: [{ fromStoreId: objectId }, { toStoreId: objectId }],
      }),
      memberModel.exists({
        organizationId: tenantObjectId,
        status: "active",
        role: { $ne: "owner" },
        storeIds: objectId,
      }),
      invitationModel.exists({
        organizationId: tenantObjectId,
        status: "pending",
        storeIds: objectId,
      }),
    ]);
  if (productStock || variantStock || transfers) {
    return {
      success: false,
      status: 409,
      message:
        "This location is used by product stock or transfers. Move or remove that data before deleting it.",
    };
  }
  if (assignedMembers || pendingInvites) {
    return {
      success: false,
      status: 409,
      message:
        "Reassign team members and revoke pending invitations for this location before deleting it.",
    };
  }

  await storeModel.deleteOne({ _id: objectId, tenantId: tenantObjectId });
  await bumpListGeneration("stores");

  // Never leave the business without a default: promote the oldest remaining
  // location if the deleted one held the flag.
  if (store.isDefault) {
    const next = await storeModel
      .findOne({ tenantId: tenantObjectId })
      .sort({ createdAt: 1, _id: 1 });
    if (next) {
      next.isDefault = true;
      try {
        await next.save();
      } catch (error) {
        // A concurrent set-default already promoted another location.
        if (!isDuplicateKeyError(error)) throw error;
      }
    }
  }

  return { success: true };
};
