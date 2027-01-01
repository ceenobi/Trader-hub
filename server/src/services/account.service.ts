import { Types } from "mongoose";
import logger from "../config/logger.js";
import { authDb } from "../config/auth.js";
import { verifyPassword } from "../libs/password.js";
import { idVariants } from "../libs/object-id.js";
import {
  destroyTenantSessions,
  destroyUserSessions,
} from "../libs/session.js";
import EmailQueue from "../models/email.model.js";
import AuditLog from "../models/audit-log.model.js";
import { recordAudit } from "./audit.service.js";
import authUserModel from "../models/auth-user.model.js";
import customerModel from "../models/customer.model.js";
import invitationModel from "../models/invitation.model.js";
import invoiceModel from "../models/invoice.model.js";
import LocationActivity from "../models/location-activity.model.js";
import memberModel from "../models/member.model.js";
import notificationModel from "../models/notification.model.js";
import paymentModel from "../models/payment.model.js";
import productModel from "../models/product.model.js";
import purchaseOrderModel from "../models/purchase-order.model.js";
import productAliasModel from "../models/product-alias.model.js";
import StockAdjustment from "../models/stock-adjustment.model.js";
import supplierModel from "../models/supplier.model.js";
import { deleteTenantCatalogueIndex } from "./catalogue-index.service.js";
import stockTransferModel from "../models/stock-transfer.model.js";
import storeModel from "../models/store.model.js";
import subscriptionPaymentModel from "../models/subscription-payment.model.js";
import subscriptionModel from "../models/subscription.model.js";
import tenantModel from "../models/tenant.model.js";
import verificationSubmissionModel from "../models/verification-submission.model.js";
import { WebhookEvent } from "../models/webhook-event.model.js";
import { isStaffRole } from "../types/auth.js";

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
        stockAdjustments: unknown[];
        invites: unknown[];
        customers: unknown[];
        invoices: unknown[];
        payments: unknown[];
        suppliers: unknown[];
        purchaseOrders: unknown[];
        auditLogs: unknown[];
        subscription: unknown;
        subscriptionPayments: unknown[];
        verificationSubmissions: unknown[];
      };
    }
  | ServiceError;

type DeleteAccountResult = { success: true; message: string } | ServiceError;

const deleteAuthUsers = async (userIds: string[]): Promise<void> => {
  const objectIds = userIds.map((id) => new Types.ObjectId(id));
  // `account`, `session` and `member` store `userId` as an ObjectId; match the
  // string form too so a record written by an older path is not left behind.
  const userIdFilter = { $in: userIds.flatMap(idVariants) };
  await Promise.all([
    authDb.collection("account").deleteMany({ userId: userIdFilter }),
    authDb.collection("session").deleteMany({ userId: userIdFilter }),
    authDb.collection("member").deleteMany({ userId: userIdFilter }),
    authDb.collection("user").deleteMany({ _id: { $in: objectIds } }),
  ]);
};

/**
 * Delete every record owned by a tenant, including its users and queued mail.
 * Callers must first confirm there are no other active members.
 *
 * Every tenant-scoped collection must be listed here: a missed one leaves
 * customer names and phone numbers in the database after the trader asked us to
 * delete them, which is both a privacy failure and a false claim on /privacy.
 * Product images are not deleted here: the upload cleanup cron removes any
 * Cloudinary asset no longer referenced by a product, so a failed sweep never
 * blocks account deletion.
 */
export const deleteTenantData = async (
  tenantId: Types.ObjectId,
): Promise<{ deletedUsers: number }> => {
  const tenantKey = tenantId.toString();
  const members = await memberModel
    .find({ organizationId: tenantKey })
    .select("userId")
    .lean();
  const memberIds = members.map((member) => member.userId.toString());
  const [memberEmails, inviteEmails] = await Promise.all([
    authUserModel.distinct("email", {
      _id: { $in: memberIds.map((id) => new Types.ObjectId(id)) },
    }),
    invitationModel.distinct("email", { organizationId: tenantKey }),
  ]);

  await Promise.all([
    storeModel.deleteMany({ tenantId }),
    productModel.deleteMany({ tenantId }),
    stockTransferModel.deleteMany({ tenantId }),
    StockAdjustment.deleteMany({ tenantId }),
    customerModel.deleteMany({ tenantId }),
    invoiceModel.deleteMany({ tenantId }),
    paymentModel.deleteMany({ tenantId }),
    supplierModel.deleteMany({ tenantId }),
    purchaseOrderModel.deleteMany({ tenantId }),
    productAliasModel.deleteMany({ tenantId }),
    LocationActivity.deleteMany({ tenantId }),
    invitationModel.deleteMany({ organizationId: tenantKey }),
    subscriptionModel.deleteMany({ tenant: tenantId }),
    subscriptionPaymentModel.deleteMany({ tenant: tenantId }),
    notificationModel.deleteMany({ tenantId }),
    // The trail is tenant data: deleting the business deletes what it did.
    // Platform rows (`admin_*`) carry no tenantId and survive.
    AuditLog.deleteMany({ tenantId }),
    verificationSubmissionModel.deleteMany({ tenantId }),
    WebhookEvent.deleteMany({ tenantId }),
    deleteTenantCatalogueIndex(tenantKey),
    EmailQueue.deleteMany({
      $or: [
        { tenantId },
        { to: { $in: [...memberEmails, ...inviteEmails] } },
      ],
    }),
    destroyTenantSessions(tenantKey, memberIds),
    deleteAuthUsers(memberIds),
    authDb
      .collection("organization")
      .deleteOne({ _id: new Types.ObjectId(tenantKey) }),
  ]);

  await tenantModel.deleteOne({ _id: tenantId });

  return { deletedUsers: memberIds.length };
};

export const deleteUserOnly = async (user: {
  _id: Types.ObjectId;
  email: string;
}): Promise<void> => {
  await Promise.all([
    invitationModel.deleteMany({ email: user.email.toLowerCase() }),
    EmailQueue.deleteMany({ to: user.email }),
    verificationSubmissionModel.deleteMany({ ownerId: user._id }),
    destroyUserSessions(user._id.toString()),
    deleteAuthUsers([user._id.toString()]),
  ]);
};

export const exportAccountService = async (
  userId: string,
): Promise<ExportAccountResult> => {
  const user = await authUserModel.findById(userId).lean();

  if (!user) {
    return { success: false, status: 404, message: "User not found" };
  }

  const exportedAt = new Date().toISOString();
  const member = await memberModel.findOne({ userId }).lean();

  // A removed member may take their own account record with them, but must not
  // receive the business's products, team, invitations, or billing history.
  if (!member || member.status !== "active") {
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
        stockAdjustments: [],
        invites: [],
        customers: [],
        invoices: [],
        payments: [],
        suppliers: [],
        purchaseOrders: [],
        auditLogs: [],
        subscription: null,
        subscriptionPayments: [],
        verificationSubmissions: [],
      },
    };
  }

  const tenantId = new Types.ObjectId(member.organizationId);
  // Match the existing route permissions: owners/managers can see the team and
  // invitations, but only owners can see payment records.
  const canSeeTeam = member.role === "owner" || member.role === "manager";
  const canSeeBilling = member.role === "owner";

  const teamMembers = canSeeTeam
    ? await memberModel.find({ organizationId: member.organizationId }).lean()
    : [];
  const teamUserIds = teamMembers.map((row) => new Types.ObjectId(row.userId));

  const [
    business,
    teamUsers,
    stores,
    products,
    stockTransfers,
    stockAdjustments,
    invites,
    subscription,
    subscriptionPayments,
    customers,
    invoices,
    payments,
    suppliers,
    purchaseOrders,
    auditLogs,
    verificationSubmissions,
  ] = await Promise.all([
    tenantModel
      .findById(tenantId)
      .select(
        "name owner isActive createdAt updatedAt verificationTier onlineCollectionsKobo",
      )
      .lean(),
    teamUserIds.length > 0
      ? authUserModel
          .find({ _id: { $in: teamUserIds } })
          .select("name email phone role emailVerified lastLoginAt createdAt")
          .lean()
      : Promise.resolve([]),
    storeModel.find({ tenantId }).lean(),
    productModel.find({ tenantId }).lean(),
    stockTransferModel.find({ tenantId }).lean(),
    StockAdjustment.find({ tenantId }).lean(),
    canSeeTeam
      ? invitationModel
          .find({ organizationId: member.organizationId })
          .select(
            "email role status expiresAt acceptedAt createdAt storeIds betaAgreementVersion betaAgreementAcceptedAt",
          )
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
    customerModel.find({ tenantId }).lean(),
    invoiceModel.find({ tenantId }).lean(),
    paymentModel.find({ tenantId }).lean(),
    supplierModel.find({ tenantId }).lean(),
    purchaseOrderModel.find({ tenantId }).lean(),
    // Same visibility as the in-app log: owner and manager.
    canSeeTeam
      ? AuditLog.find({ tenantId })
          .sort({ createdAt: -1 })
          .limit(5_000)
          .lean()
      : Promise.resolve([]),
    // Masked verification history only: raw BVN/NIN and provider records are
    // never stored, so there is nothing more to export.
    canSeeBilling
      ? verificationSubmissionModel
          .find({ tenantId })
          .select(
            "idType idLast4 status failureReason reviewReason provider providerReference submittedAt failedAt reviewedAt reviewerRole",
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
      teamMembers: teamMembers.map((row) => ({
        ...row,
        user: teamUsers.find(
          (teamUser) => teamUser._id.toString() === row.userId.toString(),
        ),
      })),
      stores,
      products,
      stockTransfers,
      stockAdjustments,
      invites,
      customers,
      invoices,
      payments,
      suppliers,
      purchaseOrders,
      auditLogs,
      subscription,
      subscriptionPayments,
      verificationSubmissions,
    },
  };
};

export const deleteAccountService = async (
  userId: string,
  password: string,
): Promise<DeleteAccountResult> => {
  const user = await authUserModel.findById(userId).lean();
  if (!user) {
    return { success: false, status: 404, message: "User not found" };
  }
  // Staff accounts must never self-delete through the trader endpoint;
  // super_admin erasure is a separate re-authenticated legal flow.
  if (isStaffRole(user.role)) {
    return {
      success: false,
      status: 403,
      message: "This account cannot be deleted from here. Contact support.",
    };
  }

  const account = await authDb.collection("account").findOne({
    // Raw driver: no casting, and the adapter stores userId as an ObjectId.
    userId: { $in: idVariants(userId) },
    providerId: "credential",
  });
  const passwordMatches = account?.password
    ? await verifyPassword(password, account.password as string)
    : false;
  if (!passwordMatches) {
    return {
      success: false,
      status: 401,
      message: "Password is incorrect.",
    };
  }

  const member = await memberModel.findOne({ userId }).lean();
  if (member?.role === "owner") {
    const otherActiveMembers = await memberModel.countDocuments({
      organizationId: member.organizationId,
      userId: { $ne: userId },
      status: "active",
    });

    if (otherActiveMembers > 0) {
      return {
        success: false,
        status: 409,
        message:
          "Remove or transfer the other team members before deleting this business.",
      };
    }

    await deleteTenantData(new Types.ObjectId(member.organizationId));
    logger.info(
      { userId, tenantId: member.organizationId },
      "Owner account and tenant deleted",
    );
    // Written *after* the delete: `deleteTenantData` removes this tenant's
    // audit rows, so an earlier risk is erased with everything else. Carrying
    // no tenantId keeps the record that a business was deleted - and by whom -
    // without resurrecting any of its data.
    await recordAudit({
      tenantId: null,
      actorId: userId,
      actorRole: "owner",
      action: "account_deleted",
      targetType: "tenant",
      targetId: member.organizationId.toString(),
      summary: "Deleted the business and their account",
      metadata: { business: true },
    });
  } else {
    await deleteUserOnly({ _id: user._id, email: user.email });
    logger.info({ userId }, "Team member account deleted");
    // The business still exists, so its owner keeps this row.
    await recordAudit({
      tenantId: member?.organizationId?.toString() ?? null,
      actorId: userId,
      actorRole: "staff",
      action: "account_deleted",
      targetType: "user",
      targetId: userId,
      summary: "Closed their own account",
    });
  }

  await destroyUserSessions(userId);

  return {
    success: true,
    message: "Your account and personal data have been deleted.",
  };
};
