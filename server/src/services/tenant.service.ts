import { Types } from "mongoose";
import type { z } from "zod";
import logger from "../config/logger.js";
import { deleteFromCloudinary } from "../config/upload.js";
import { bumpListGeneration } from "../libs/cache.js";
import { getCache, setCache } from "../libs/cache.js";
import { paystackProvider } from "./paystack.provider.js";
import {
  isOnlineCollectionsCapped,
  shouldWarnOnlineCollections,
} from "../libs/kyc.js";
import type {
  payoutAccountSchema,
  updateBusinessProfileSchema,
} from "../libs/validations.js";
import { logLocationActivity } from "./location-activity.service.js";
import { recordAudit } from "./audit.service.js";
import storeModel from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";
import memberModel from "../models/member.model.js";
import { authDb } from "../config/auth.js";
import type { TenantRole } from "../types/tenant.js";
import {
  isStoreInScope,
  storeIdStrings,
  storeNamesFor,
  validateStoreSelection,
  type StoreScope,
} from "../libs/store-scope.js";

type ServiceError = { success: false; status: number; message: string };

export type TenantMember = {
  _id: string;
  name: string;
  email: string;
  phone: string;
  tenantRole: TenantRole;
  emailVerified: boolean;
  lastLoginAt?: Date;
  createdAt?: Date;
  isSelf: boolean;
  /** Assigned locations; empty for owners, who are always unrestricted. */
  storeIds: string[];
  storeNames: string[];
};

type TenantSummaryResult =
  | {
      success: true;
      tenant: {
        _id: string;
        name: string;
        owner: string;
        role: TenantRole;
        memberCount: number;
        payoutAccount: {
          bankName: string;
          bankCode?: string;
          accountNumber: string;
          accountName: string;
        } | null;
        /** Online card/transfer checkout is paused after repeated lost chargebacks. */
        paymentsSuspended: boolean;
        paymentsSuspendedAt: Date | null;
        paymentsSuspendedReason: string | null;
        lostChargebackCount: number;
        /** Owner switch for AI order capture. */
        aiEnabled: boolean;
        verificationTier: 0 | 1;
        onlineCollectionsKobo: number;
        onlineCollectionsWarning: boolean;
        onlineCollectionsCapped: boolean;
      };
    }
  | ServiceError;

type ListMembersResult =
  | { success: true; members: TenantMember[] }
  | ServiceError;

type UpdateMemberRoleResult =
  | { success: true; member: TenantMember }
  | ServiceError;

type RemoveMemberResult = { success: true; message: string } | ServiceError;

const roleRank: Record<TenantRole, number> = {
  owner: 3,
  manager: 2,
  staff: 1,
};

const toMember = (
  user: {
    _id: Types.ObjectId;
    name: string;
    email: string;
    phone?: string;
    emailVerified: boolean;
    lastLoginAt?: Date;
    createdAt?: Date;
  },
  role: TenantRole,
  actorId: string,
  storeIds: string[] = [],
  storeNameById: Map<string, string> = new Map(),
): TenantMember => ({
  _id: user._id.toString(),
  name: user.name,
  email: user.email,
  phone: user.phone ?? "",
  tenantRole: role,
  emailVerified: user.emailVerified,
  lastLoginAt: user.lastLoginAt,
  createdAt: user.createdAt,
  isSelf: user._id.toString() === actorId,
  storeIds,
  storeNames: storeIds.map((id) => storeNameById.get(id) ?? "Archived location"),
});

export const getTenantSummaryService = async (
  tenantId: string,
  actorId: string,
): Promise<TenantSummaryResult> => {
  const [tenant, actor, memberCount, owner] = await Promise.all([
    tenantModel
      .findById(tenantId)
      .select(
        "name owner payoutAccount paymentsSuspendedAt paymentsSuspendedReason lostChargebackCount aiEnabled onlineCollectionsKobo verificationTier",
      )
      .lean(),
    memberModel.findOne({ userId: actorId }).lean(),
    memberModel.countDocuments({
      organizationId: tenantId,
      status: "active",
    }),
    memberModel
      .findOne({ organizationId: tenantId, role: "owner" })
      .select("userId")
      .lean(),
  ]);

  if (!tenant || !actor) {
    return {
      success: false,
      status: 404,
      message: "Business not found.",
    };
  }

  return {
    success: true,
    tenant: {
      _id: tenant._id.toString(),
      name: tenant.name,
      owner: owner?.userId?.toString() ?? tenant.owner.toString(),
      role: actor.role,
      memberCount,
      payoutAccount: tenant.payoutAccount ?? null,
      paymentsSuspended: Boolean(tenant.paymentsSuspendedAt),
      paymentsSuspendedAt: tenant.paymentsSuspendedAt ?? null,
      paymentsSuspendedReason: tenant.paymentsSuspendedReason ?? null,
      lostChargebackCount: tenant.lostChargebackCount ?? 0,
      aiEnabled: Boolean(tenant.aiEnabled),
      verificationTier: (tenant.verificationTier ?? 0) >= 1 ? 1 : 0,
      onlineCollectionsKobo: Math.max(0, tenant.onlineCollectionsKobo ?? 0),
      onlineCollectionsWarning: shouldWarnOnlineCollections(tenant),
      onlineCollectionsCapped:
        (tenant.verificationTier ?? 0) < 1 &&
        isOnlineCollectionsCapped(tenant, 0),
    },
  };
};

/**
 * Store (or clear) the regular bank account customers can pay into. Only the
 * owner can change it; the route enforces that.
 */
export const setPayoutAccountService = async (
  tenantId: string,
  input: z.infer<typeof payoutAccountSchema> | null,
  actorId?: string,
): Promise<
  | {
      success: true;
      payoutAccount: {
        bankName: string;
        bankCode?: string;
        accountNumber: string;
        accountName: string;
      } | null;
    }
  | ServiceError
> => {
  const tenantObjectId = new Types.ObjectId(tenantId);

  const existing = await tenantModel
    .findById(tenantObjectId)
    .select("name paystackSubaccountCode");
  if (!existing) {
    return { success: false, status: 404, message: "Business not found." };
  }

  let payoutAccount: {
    bankName: string;
    bankCode: string;
    accountNumber: string;
    accountName: string;
  } | null = null;
  let subaccountCode: string | undefined;

  if (input) {
    try {
      // The official name comes from Paystack, never from the client.
      const accountName = await paystackProvider.resolveAccount(
        input.accountNumber,
        input.bankCode,
      );
      payoutAccount = {
        bankName: input.bankName,
        bankCode: input.bankCode,
        accountNumber: input.accountNumber,
        accountName,
      };
    } catch (error) {
      logger.warn({ err: error }, "Payout account could not be resolved");
      return {
        success: false,
        status: 422,
        message:
          error instanceof Error
            ? error.message
            : "Could not verify this account with Paystack.",
      };
    }

    try {
      subaccountCode = await paystackProvider.ensureSubaccount({
        subaccountCode: existing.paystackSubaccountCode,
        businessName: existing.name,
        bankCode: input.bankCode,
        accountNumber: input.accountNumber,
        // Ownashop keeps no per-payment share for now; subscriptions fund it.
        percentageCharge: 0,
      });
    } catch (error) {
      // Bank transfers still work with the saved account, so keep it and
      // leave online payments disabled by clearing the subaccount.
      logger.warn(
        { err: error, tenantId },
        "Settlement subaccount could not be created",
      );
    }
  }

  const update = payoutAccount
    ? {
        $set: {
          payoutAccount,
          ...(subaccountCode && { paystackSubaccountCode: subaccountCode }),
        },
        ...(subaccountCode ? {} : { $unset: { paystackSubaccountCode: 1 } }),
      }
    : { $unset: { payoutAccount: 1, paystackSubaccountCode: 1 } };
  const tenant = await tenantModel.findByIdAndUpdate(tenantObjectId, update, {
    returnDocument: "after",
  });
  if (!tenant) {
    return { success: false, status: 404, message: "Business not found." };
  }

  logger.info(
    { tenantId, removed: input === null },
    input ? "Payout account saved" : "Payout account removed",
  );

  await recordAudit({
    tenantId,
    actorId,
    action: "payout_account_changed",
    targetType: "tenant",
    targetId: tenantId,
    summary: input
      ? `Saved a payout account (${input.bankName})`
      : "Removed the payout account",
    // Never the account number: it is personal financial data and adds nothing
    // to "who changed where the money goes".
    metadata: { bank: input?.bankName ?? null },
  });

  return { success: true, payoutAccount: tenant.payoutAccount ?? null };
};

const BANKS_CACHE_KEY = "ownashop:v1:paystack:banks:NGN";
const BANKS_CACHE_SECONDS = 24 * 3600;

/** Paystack's list repeats some codes; a select needs one option per code. */
const dedupeBanks = (
  banks: Array<{ name: string; code: string }>,
): Array<{ name: string; code: string }> => {
  const byCode = new Map<string, { name: string; code: string }>();
  for (const bank of banks) {
    if (bank.code && !byCode.has(bank.code)) byCode.set(bank.code, bank);
  }
  return [...byCode.values()];
};

/** Paystack's NGN bank list, cached for a day (falls back to a live call). */
export const listBanksService = async (): Promise<
  Array<{ name: string; code: string }>
> => {
  const cached = await getCache(BANKS_CACHE_KEY);
  if (cached) {
    try {
      return dedupeBanks(
        JSON.parse(cached) as Array<{ name: string; code: string }>,
      );
    } catch {
      // Ignore a corrupt cache entry and fetch fresh data.
    }
  }

  const banks = dedupeBanks(await paystackProvider.listBanks("NGN"));
  await setCache(BANKS_CACHE_KEY, JSON.stringify(banks), BANKS_CACHE_SECONDS);
  return banks;
};

export const listTenantMembersService = async (
  tenantId: string,
  actorId: string,
  actorRole: TenantRole,
  actorScope: StoreScope,
): Promise<ListMembersResult> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const [allMembers, allStores, activeStores] = await Promise.all([
    memberModel
      .find({ organizationId: tenantId, status: "active" })
      .lean(),
    storeModel
      .find({ tenantId: tenantObjectId })
      .select("_id store.location")
      .lean(),
    storeModel
      .find({ tenantId: tenantObjectId, archivedAt: { $exists: false } })
      .select("_id")
      .lean(),
  ]);

  if (allMembers.length === 0) {
    return {
      success: false,
      status: 404,
      message: "Business not found.",
    };
  }

  const allActiveStoreIds = activeStores.map((store) => store._id.toString());
  const storeNameById = new Map(
    allStores.map((store) => [store._id.toString(), store.store.location]),
  );
  const effectiveStoreIds = (member: (typeof allMembers)[number]): string[] => {
    if (member.role === "owner") return [];
    return Array.isArray(member.storeIds)
      ? storeIdStrings(member.storeIds)
      : allActiveStoreIds;
  };

  // Scoped managers only see the owner and teammates who share at least one
  // of their locations; owners see everyone.
  const members =
    actorRole === "owner" || actorScope === null
      ? allMembers
      : allMembers.filter((member) => {
          if (member.role === "owner") return true;
          return effectiveStoreIds(member).some((id) =>
            isStoreInScope(actorScope, id),
          );
        });

  const users = await authUserModel
    .find({ _id: { $in: members.map((member) => member.userId) } })
    .select("name email phone emailVerified lastLoginAt createdAt")
    .lean();
  const usersById = new Map(users.map((user) => [user._id.toString(), user]));

  return {
    success: true,
    members: members
      .flatMap((member) => {
        const user = usersById.get(member.userId.toString());
        return user
          ? [
              toMember(
                user,
                member.role,
                actorId,
                effectiveStoreIds(member),
                storeNameById,
              ),
            ]
          : [];
      })
      .sort((first, second) => {
        const rankDifference =
          roleRank[second.tenantRole] - roleRank[first.tenantRole];
        if (rankDifference !== 0) return rankDifference;
        return (
          (first.createdAt?.getTime() ?? 0) - (second.createdAt?.getTime() ?? 0)
        );
      }),
  };
};

export const updateTenantMemberRoleService = async ({
  tenantId,
  actorId,
  actorRole,
  targetUserId,
  role,
  storeIds,
}: {
  tenantId: string;
  actorId: string;
  actorRole: TenantRole;
  targetUserId: string;
  role?: "manager" | "staff";
  storeIds?: string[];
}): Promise<UpdateMemberRoleResult> => {
  if (actorRole !== "owner") {
    return {
      success: false,
      status: 403,
      message: "Only the business owner can change team roles or locations.",
    };
  }

  if (targetUserId === actorId) {
    return {
      success: false,
      status: 400,
      message: "You cannot change your own role.",
    };
  }

  if (!Types.ObjectId.isValid(targetUserId)) {
    return {
      success: false,
      status: 400,
      message: "Invalid team member.",
    };
  }

  let selectedStoreIds: string[] | undefined;
  if (storeIds !== undefined) {
    const selection = await validateStoreSelection(tenantId, storeIds);
    if (!selection.success) return selection;
    selectedStoreIds = selection.storeIds;
  }

  const target = await memberModel.findOne({
    userId: targetUserId,
    organizationId: tenantId,
    status: "active",
  });

  if (!target) {
    return {
      success: false,
      status: 404,
      message: "Team member not found.",
    };
  }

  if (target.role === "owner") {
    return {
      success: false,
      status: 403,
      message: "The business owner’s role cannot be changed.",
    };
  }

  const previousRole = target.role;
  const previousStoreIds = storeIdStrings(target.storeIds);
  if (role !== undefined) target.role = role;
  if (selectedStoreIds !== undefined) {
    target.storeIds = selectedStoreIds.map((id) => new Types.ObjectId(id));
  } else if (!Array.isArray(target.storeIds)) {
    // Pin a legacy "all locations" member to today's locations so later store
    // additions do not silently widen their access.
    const activeStores = await storeModel
      .find({
        tenantId: new Types.ObjectId(tenantId),
        archivedAt: { $exists: false },
      })
      .select("_id")
      .lean();
    target.storeIds = activeStores.map((store) => store._id);
  }
  await target.save();

  const finalStoreIds = storeIdStrings(target.storeIds);
  const storeNames = await storeNamesFor(tenantId, finalStoreIds);
  const user = await authUserModel.findById(targetUserId).lean();
  if (!user) {
    return { success: false, status: 404, message: "Team member not found." };
  }

  const changes: string[] = [];
  if (role !== undefined && previousRole !== target.role) {
    changes.push(`role from ${previousRole} to ${target.role}`);
  }
  if (
    selectedStoreIds !== undefined ||
    previousStoreIds.join(",") !== finalStoreIds.join(",")
  ) {
    const names = finalStoreIds
      .map((id) => storeNames.get(id) ?? "Archived location")
      .join(", ");
    changes.push(`locations to ${names || "none"}`);
  }

  logger.info(
    {
      tenantId,
      targetUserId,
      role: target.role,
      storeIds: finalStoreIds,
      actorId,
    },
    "Tenant member updated",
  );

  await recordAudit({
    tenantId,
    actorId,
    actorRole,
    action: "member_role_changed",
    targetType: "user",
    targetId: targetUserId,
    summary: `Updated ${user.name || user.email}'s ${changes.join(" and ") || "team access"}`,
    metadata: {
      from: previousRole,
      to: target.role,
      storeIds: finalStoreIds.join(","),
    },
  });

  return {
    success: true,
    member: toMember(
      user,
      target.role,
      actorId,
      finalStoreIds,
      storeNames,
    ),
  };
};

export const removeTenantMemberService = async ({
  tenantId,
  actorId,
  actorRole,
  actorScope,
  targetUserId,
}: {
  tenantId: string;
  actorId: string;
  actorRole: TenantRole;
  actorScope: StoreScope;
  targetUserId: string;
}): Promise<RemoveMemberResult> => {
  if (actorRole === "staff") {
    return {
      success: false,
      status: 403,
      message: "Staff members cannot remove team members.",
    };
  }

  if (targetUserId === actorId) {
    return {
      success: false,
      status: 400,
      message: "You cannot remove yourself from the business.",
    };
  }

  if (!Types.ObjectId.isValid(targetUserId)) {
    return {
      success: false,
      status: 400,
      message: "Invalid team member.",
    };
  }

  const target = await memberModel.findOne({
    userId: targetUserId,
    organizationId: tenantId,
    status: "active",
  });

  if (!target) {
    return {
      success: false,
      status: 404,
      message: "Team member not found.",
    };
  }

  if (target.role === "owner") {
    return {
      success: false,
      status: 403,
      message: "The business owner cannot be removed.",
    };
  }

  if (actorRole === "manager") {
    if (target.role !== "staff") {
      return {
        success: false,
        status: 403,
        message: "Managers can only remove staff members.",
      };
    }
    const activeStores = await storeModel
      .find({
        tenantId: new Types.ObjectId(tenantId),
        archivedAt: { $exists: false },
      })
      .select("_id")
      .lean();
    const assigned = Array.isArray(target.storeIds)
      ? storeIdStrings(target.storeIds)
      : activeStores.map((store) => store._id.toString());
    if (
      assigned.length === 0 ||
      assigned.some((id) => !isStoreInScope(actorScope, id))
    ) {
      return {
        success: false,
        status: 403,
        message: "Managers can only remove staff assigned to their locations.",
      };
    }
  }

  target.status = "removed";
  target.removedAt = new Date();
  await target.save();
  // Keep the session: every tenant route rejects a removed member (403) and
  // the client can send them to /access-removed instead of a bare login page.
  // Access to the business ends now through the member status, not the cookie.
  logger.info(
    { tenantId, targetUserId, actorId },
    "Tenant member removed",
  );

  await recordAudit({
    tenantId,
    actorId,
    actorRole,
    action: "member_removed",
    targetType: "user",
    targetId: targetUserId,
    summary: `Removed a ${target.role} from the team`,
    metadata: { role: target.role },
  });

  return {
    success: true,
    message: "Team member removed.",
  };
};

/**
 * Business-level profile edit. Business data is duplicated on every store
 * (existing readers assume that), so an update cascades to all stores and the
 * tenant name in one operation. Owner-only at the route level.
 */
export const updateBusinessProfileService = async (
  tenantId: string,
  actorId: string,
  input: z.infer<typeof updateBusinessProfileSchema>,
): Promise<
  | {
      success: true;
      profile: {
        businessName: string;
        category: string[];
        address: string;
        logo: { url: string; publicId: string } | null;
      };
    }
  | ServiceError
> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const tenant = await tenantModel.findById(tenantObjectId);
  if (!tenant) {
    return { success: false, status: 404, message: "Business not found." };
  }

  const firstStore = await storeModel
    .findOne({ tenantId: tenantObjectId, archivedAt: { $exists: false } })
    .sort({ createdAt: 1, _id: 1 });
  if (!firstStore) {
    return {
      success: false,
      status: 404,
      message: "No business location found.",
    };
  }

  const oldLogoPublicId = firstStore.logo?.publicId;
  const storeIds = await storeModel
    .find({ tenantId: tenantObjectId })
    .select("_id")
    .lean();

  const storeFields: Record<string, unknown> = {};
  if (input.businessName !== undefined) {
    storeFields.businessName = input.businessName;
  }
  if (input.category !== undefined) storeFields.category = input.category;
  if (input.address !== undefined) storeFields.address = input.address;

  if (input.logo !== undefined) {
    if (input.logo === null) {
      await storeModel.updateMany(
        { tenantId: tenantObjectId },
        { $unset: { logo: 1 } },
      );
    } else {
      await storeModel.updateMany(
        { tenantId: tenantObjectId },
        { $set: { logo: input.logo } },
      );
    }
  }
  if (Object.keys(storeFields).length > 0) {
    await storeModel.updateMany(
      { tenantId: tenantObjectId },
      { $set: storeFields },
    );
  }
  if (input.businessName !== undefined) {
    tenant.name = input.businessName;
    await tenant.save();
    // Better Auth's organization carries the same display name.
    await authDb
      .collection("organization")
      .updateOne(
        { _id: tenantObjectId },
        { $set: { name: input.businessName } },
      );
  }

  // Delete the replaced asset only after the database write succeeded.
  if (
    input.logo !== undefined &&
    oldLogoPublicId &&
    oldLogoPublicId !== input.logo?.publicId
  ) {
    try {
      await deleteFromCloudinary(oldLogoPublicId);
    } catch (error) {
      logger.error(
        { err: error, publicId: oldLogoPublicId },
        "Replaced business logo could not be deleted",
      );
    }
  }

  await bumpListGeneration("stores");

  const changed = [
    input.businessName !== undefined && "name",
    input.category !== undefined && "categories",
    input.address !== undefined && "address",
    input.logo !== undefined && (input.logo === null ? "logo removed" : "logo"),
  ].filter((entry): entry is string => Boolean(entry));
  if (changed.length > 0) {
    await Promise.all(
      storeIds.map((store) =>
        logLocationActivity({
          tenantId,
          storeId: store._id.toString(),
          actorId,
          type: "location_update",
          message: `Business profile updated: ${changed.join(", ")}`,
        }),
      ),
    );
    // One row, not one per store: the trader changed the business once.
    await recordAudit({
      tenantId,
      actorId,
      action: "business_profile_changed",
      targetType: "tenant",
      targetId: tenantId,
      summary: `Updated the business profile (${changed.join(", ")})`,
      metadata: { fields: changed.join(", ") },
    });
  }

  return {
    success: true,
    profile: {
      businessName: input.businessName ?? firstStore.businessName,
      category: input.category ?? firstStore.category,
      address: input.address ?? firstStore.address,
      logo:
        input.logo === undefined ? (firstStore.logo ?? null) : input.logo,
    },
  };
};

/**
 * Turns AI order capture on or off for the business. Owner-only at the route.
 * The feature stays hidden while the server has no AI provider configured.
 */
export const setAiOrderCaptureService = async ({
  tenantId,
  actorId,
  enabled,
}: {
  tenantId: string;
  actorId: string;
  enabled: boolean;
}): Promise<{ success: true; aiEnabled: boolean } | ServiceError> => {
  const tenant = await tenantModel
    .findById(tenantId)
    .select("aiEnabled")
    .lean();
  if (!tenant) {
    return { success: false, status: 404, message: "Business not found." };
  }

  await tenantModel.updateOne(
    { _id: new Types.ObjectId(tenantId) },
    { $set: { aiEnabled: enabled } },
  );
  await recordAudit({
    tenantId,
    actorId,
    action: "ai_settings_changed",
    targetType: "tenant",
    targetId: tenantId,
    summary: enabled
      ? "Turned on AI order capture"
      : "Turned off AI order capture",
    metadata: { aiEnabled: enabled },
  });

  return { success: true, aiEnabled: enabled };
};
