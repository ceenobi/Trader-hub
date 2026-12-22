import { Types } from "mongoose";
import storeModel from "../models/store.model.js";

/**
 * Locations a request may touch. `null` means unrestricted (the owner);
 * otherwise it is the list of assigned store ids (possibly empty, which
 * matches no records).
 */
export type StoreScope = string[] | null;

export const STORE_ACCESS_DENIED_MESSAGE =
  "You do not have access to this location.";

export const isStoreInScope = (scope: StoreScope, storeId: string): boolean =>
  scope === null || scope.includes(storeId);

/** Mongo filter fragment limiting a `storeId`-like field to the scope. */
export const scopeStoreFilter = (
  scope: StoreScope,
  field = "storeId",
): Record<string, unknown> =>
  scope === null
    ? {}
    : {
        [field]: {
          $in: scope
            .filter((id) => Types.ObjectId.isValid(id))
            .map((id) => new Types.ObjectId(id)),
        },
      };

export const storeAccessDenied = (): {
  success: false;
  status: number;
  message: string;
} => ({
  success: false,
  status: 403,
  message: STORE_ACCESS_DENIED_MESSAGE,
});

export type ValidatedStoreSelection =
  | { success: true; storeIds: string[]; storeNames: string[] }
  | { success: false; status: number; message: string };

/**
 * Validates a list of store ids chosen for a member or invite: they must be
 * well-formed, belong to the tenant, and not be archived.
 */
export const validateStoreSelection = async (
  tenantId: string,
  input: string[],
): Promise<ValidatedStoreSelection> => {
  const unique = [
    ...new Set(input.map((id) => id.trim().toLowerCase())),
  ].filter(Boolean);

  if (unique.length === 0) {
    return {
      success: false,
      status: 400,
      message: "Choose at least one location for this team member.",
    };
  }

  if (unique.some((id) => !Types.ObjectId.isValid(id))) {
    return { success: false, status: 400, message: "Invalid location." };
  }

  const stores = await storeModel
    .find({
      _id: { $in: unique.map((id) => new Types.ObjectId(id)) },
      tenantId: new Types.ObjectId(tenantId),
      archivedAt: { $exists: false },
    })
    .select("_id store.location")
    .lean();

  const byId = new Map(stores.map((store) => [store._id.toString(), store]));
  const missing = unique.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    return {
      success: false,
      status: 400,
      message: "Choose active locations that belong to this business.",
    };
  }

  return {
    success: true,
    storeIds: unique,
    storeNames: unique.map((id) => byId.get(id)!.store.location),
  };
};

/** Resolves display names for any store ids (including archived ones). */
export const storeNamesFor = async (
  tenantId: string,
  storeIds: string[],
): Promise<Map<string, string>> => {
  const valid = storeIds.filter((id) => Types.ObjectId.isValid(id));
  if (valid.length === 0) return new Map();
  const stores = await storeModel
    .find({
      _id: { $in: valid.map((id) => new Types.ObjectId(id)) },
      tenantId: new Types.ObjectId(tenantId),
    })
    .select("_id store.location")
    .lean();
  return new Map(
    stores.map((store) => [store._id.toString(), store.store.location]),
  );
};

export const storeIdStrings = (
  value: Array<Types.ObjectId | string> | undefined | null,
): string[] =>
  Array.isArray(value) ? value.map((id) => id.toString()) : [];
