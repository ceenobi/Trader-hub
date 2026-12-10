import type { Types } from "mongoose";
import logger from "../config/logger.js";
import { verifyPassword } from "../libs/password.js";
import {
  destroyTenantSessions,
  destroyUserSessions,
} from "../libs/session.js";
import EmailQueue from "../models/email.model.js";
import productModel from "../models/product.model.js";
import stockTransferModel from "../models/stock-transfer.model.js";
import storeModel from "../models/store.model.js";
import subscriptionPaymentModel from "../models/subscription-payment.model.js";
import subscriptionModel from "../models/subscription.model.js";
import tenantInviteModel from "../models/tenant-invite.model.js";
import tenantModel from "../models/tenant.model.js";
import userModel from "../models/user.model.js";

type ServiceError = { success: false; status: number; message: string };

type ExportAccountResult =
  | {
      success: true;
      data: {
        exportedAt: string;
        account: unknown;
        business: unknown;
        teamMembers: unknown[];
        stores: unknown[];
        products: unknown[];
        stockTransfers: unknown[];
        invites: unknown[];
        subscription: unknown;
        subscriptionPayments: unknown[];
      };
    }
  | ServiceError;

type DeleteAccountResult = { success: true; message: string } | ServiceError;

/**
 * Delete every record owned by a tenant, including its users and queued mail.
 * Callers must first confirm there are no other active members.
 *
 * Product images are not deleted here: the upload cleanup cron removes any
 * Cloudinary asset no longer referenced by a product, so a failed sweep never
 * blocks account deletion.
 */
export const deleteTenantData = async (
  tenantId: Types.ObjectId,
): Promise<{ deletedUsers: number }> => {
  const [memberEmails, inviteEmails, memberIds] = await Promise.all([
    userModel.distinct("email", { tenantId }),
    tenantInviteModel.distinct("email", { tenant: tenantId }),
    userModel.distinct("_id", { tenantId }),
  ]);

  await Promise.all([
    storeModel.deleteMany({ tenantId }),
    productModel.deleteMany({ tenantId }),
    stockTransferModel.deleteMany({ tenantId }),
    tenantInviteModel.deleteMany({ tenant: tenantId }),
    subscriptionModel.deleteMany({ tenant: tenantId }),
    subscriptionPaymentModel.deleteMany({ tenant: tenantId }),
    EmailQueue.deleteMany({
      to: { $in: [...memberEmails, ...inviteEmails] },
    }),
    userModel.deleteMany({ tenantId }),
    destroyTenantSessions(
      tenantId.toString(),
      memberIds.map((id) => id.toString()),
    ),
  ]);

  await tenantModel.deleteOne({ _id: tenantId });

  return { deletedUsers: memberIds.length };
};

export const deleteUserOnly = async (user: {
  _id: Types.ObjectId;
  email: string;
  tenantId: Types.ObjectId;
}): Promise<void> => {
  await Promise.all([
    userModel.deleteOne({ _id: user._id }),
    tenantInviteModel.deleteMany({
      tenant: user.tenantId,
      email: user.email.toLowerCase(),
    }),
    EmailQueue.deleteMany({ to: user.email }),
    destroyUserSessions(user._id.toString()),
  ]);
};

export const exportAccountService = async (
  userId: string,
): Promise<ExportAccountResult> => {
  const user = await userModel
    .findById(userId)
    .select(
      "-password -otp -otpLastSentAt -accountNoticeSentAt -resetPasswordToken -resetPasswordExpiresAt -failedLoginAttempts -lockoutUntil",
    )
    .lean();

  if (!user) {
    return { success: false, status: 404, message: "User not found" };
  }

  const exportedAt = new Date().toISOString();

  // A removed member may take their own account record with them, but must not
  // receive the business's products, team, invitations, or billing history.
  if (user.membershipStatus !== "active") {
    return {
      success: true,
      data: {
        exportedAt,
        account: user,
        business: null,
        teamMembers: [],
        stores: [],
        products: [],
        stockTransfers: [],
        invites: [],
        subscription: null,
        subscriptionPayments: [],
      },
    };
  }

  const tenantId = user.tenantId;
  // Match the existing route permissions: owners/managers can see the team and
  // invitations, but only owners can see payment records.
  const canSeeTeam =
    user.tenantRole === "owner" || user.tenantRole === "manager";
  const canSeeBilling = user.tenantRole === "owner";

  const [
    business,
    teamMembers,
    stores,
    products,
    stockTransfers,
    invites,
    subscription,
    subscriptionPayments,
  ] = await Promise.all([
    tenantModel
      .findById(tenantId)
      .select("name owner isActive createdAt updatedAt")
      .lean(),
    canSeeTeam
      ? userModel
          .find({ tenantId })
          .select(
            "name email phone role tenantRole membershipStatus emailVerified lastLoginAt createdAt",
          )
          .lean()
      : Promise.resolve([]),
    storeModel.find({ tenantId }).lean(),
    productModel.find({ tenantId }).lean(),
    stockTransferModel.find({ tenantId }).lean(),
    canSeeTeam
      ? tenantInviteModel
          .find({ tenant: tenantId })
          .select("email role status expiresAt acceptedAt createdAt")
          .lean()
      : Promise.resolve([]),
    subscriptionModel
      .findOne({ tenant: tenantId })
      .select(
        "planId status currentPeriodEnd trialStartedAt trialEndsAt willRenew createdAt",
      )
      .lean(),
    canSeeBilling
      ? subscriptionPaymentModel
          .find({ tenant: tenantId })
          .select(
            "planId reference amount currency status paidAt periodEnd createdAt",
          )
          .lean()
      : Promise.resolve([]),
  ]);

  return {
    success: true,
    data: {
      exportedAt,
      account: user,
      business,
      teamMembers,
      stores,
      products,
      stockTransfers,
      invites,
      subscription,
      subscriptionPayments,
    },
  };
};

export const deleteAccountService = async (
  userId: string,
  password: string,
): Promise<DeleteAccountResult> => {
  const user = await userModel.findById(userId).select("+password");

  if (!user) {
    return { success: false, status: 404, message: "User not found" };
  }

  const passwordMatches = await verifyPassword(password, user.password);
  if (!passwordMatches) {
    return {
      success: false,
      status: 401,
      message: "Password is incorrect.",
    };
  }

  if (user.tenantRole === "owner") {
    const otherActiveMembers = await userModel.countDocuments({
      tenantId: user.tenantId,
      _id: { $ne: user._id },
      membershipStatus: "active",
    });

    if (otherActiveMembers > 0) {
      return {
        success: false,
        status: 409,
        message:
          "Remove or transfer the other team members before deleting this business.",
      };
    }

    await deleteTenantData(user.tenantId);
    logger.info(
      { userId: user._id, tenantId: user.tenantId },
      "Owner account and tenant deleted",
    );
  } else {
    await deleteUserOnly({
      _id: user._id,
      email: user.email,
      tenantId: user.tenantId,
    });
    logger.info(
      { userId: user._id, tenantId: user.tenantId },
      "Team member account deleted",
    );
  }

  await destroyUserSessions(userId);

  return {
    success: true,
    message: "Your account and personal data have been deleted.",
  };
};
