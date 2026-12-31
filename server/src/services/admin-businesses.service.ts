import { Types } from "mongoose";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";
import Subscription from "../models/subscription.model.js";
import SubscriptionPayment from "../models/subscription-payment.model.js";
import Store from "../models/store.model.js";
import memberModel from "../models/member.model.js";
import Product from "../models/product.model.js";
import Customer from "../models/customer.model.js";
import Invoice from "../models/invoice.model.js";
import Payment from "../models/payment.model.js";
import type { SubscriptionStatus } from "../types/subscription.js";
import type { BillingPlanId } from "../types/subscription.js";
import verificationSubmissionModel from "../models/verification-submission.model.js";
import { tenantVerificationSummary } from "./verification.service.js";
import { listTenantAudit } from "./audit.service.js";

export type BusinessStanding = "active" | "suspended" | "payments_paused";

export const businessStanding = (tenant: {
  suspendedAt?: Date | null;
  paymentsSuspendedAt?: Date | null;
}): BusinessStanding => {
  if (tenant.suspendedAt) return "suspended";
  if (tenant.paymentsSuspendedAt) return "payments_paused";
  return "active";
};

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type ListBusinessesQuery = {
  search?: string;
  status?: BusinessStanding;
  subscriptionStatus?: SubscriptionStatus;
  page: number;
  limit: number;
};

export const listBusinesses = async (query: ListBusinessesQuery) => {
  const and: Record<string, unknown>[] = [];

  if (query.status === "active") {
    and.push({ suspendedAt: null, paymentsSuspendedAt: null });
  } else if (query.status === "suspended") {
    and.push({ suspendedAt: { $ne: null } });
  } else if (query.status === "payments_paused") {
    and.push({ suspendedAt: null, paymentsSuspendedAt: { $ne: null } });
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), "i");
    const ownerIds = await authUserModel
      .find({
        $or: [{ name: regex }, { email: regex }, { phone: regex }],
      })
      .select("_id")
      .limit(500)
      .lean();
    and.push({
      $or: [
        { name: regex },
        { owner: { $in: ownerIds.map((owner) => owner._id) } },
      ],
    });
  }

  if (query.subscriptionStatus) {
    const tenantIds = await Subscription.distinct("tenant", {
      status: { $eq: query.subscriptionStatus },
    });
    and.push({ _id: { $in: tenantIds } });
  }

  const filter = and.length > 0 ? { $and: and } : {};

  const [tenants, total] = await Promise.all([
    tenantModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    tenantModel.countDocuments(filter),
  ]);

  const ids = tenants.map((tenant) => tenant._id);
  if (ids.length === 0) {
    return { items: [], total, page: query.page, limit: query.limit };
  }

  const ownerIds = tenants
    .map((tenant) => tenant.owner)
    .filter((owner): owner is Types.ObjectId => Boolean(owner));

  const [owners, subscriptions, storeCounts, memberCounts] = await Promise.all([
    authUserModel
      .find({ _id: { $in: ownerIds } })
      .select("name email phone")
      .lean(),
    Subscription.find({ tenant: { $in: ids } })
      .select("tenant status planId currentPeriodEnd trialEndsAt willRenew")
      .lean(),
    Store.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { tenantId: { $in: ids }, archivedAt: null } },
      { $group: { _id: "$tenantId", count: { $sum: 1 } } },
    ]),
    memberModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      {
        $match: {
          organizationId: { $in: ids },
          status: { $ne: "removed" },
        },
      },
      { $group: { _id: "$organizationId", count: { $sum: 1 } } },
    ]),
  ]);

  const ownerById = new Map(owners.map((owner) => [owner._id.toString(), owner]));
  const subscriptionByTenant = new Map(
    subscriptions.map((sub) => [sub.tenant.toString(), sub]),
  );
  const storeCountByTenant = new Map(
    storeCounts.map((row) => [row._id.toString(), row.count]),
  );
  const memberCountByTenant = new Map(
    memberCounts.map((row) => [row._id.toString(), row.count]),
  );

  return {
    items: tenants.map((tenant) => {
      const owner = ownerById.get(tenant.owner?.toString());
      const subscription = subscriptionByTenant.get(tenant._id.toString());
      return {
        id: tenant._id.toString(),
        name: tenant.name,
        createdAt: tenant.createdAt,
        status: businessStanding(tenant),
        suspendedAt: tenant.suspendedAt ?? null,
        suspendedReason: tenant.suspendedReason ?? null,
        paymentsSuspendedAt: tenant.paymentsSuspendedAt ?? null,
        paymentsSuspendedReason: tenant.paymentsSuspendedReason ?? null,
        owner: owner
          ? {
              id: owner._id.toString(),
              name: owner.name,
              email: owner.email,
              phone: owner.phone ?? "",
            }
          : null,
        subscription: {
          status: (subscription?.status as SubscriptionStatus | undefined) ?? null,
          planId: (subscription?.planId as BillingPlanId | undefined) ?? null,
          currentPeriodEnd: subscription?.currentPeriodEnd ?? null,
          trialEndsAt: subscription?.trialEndsAt ?? null,
          willRenew: subscription?.willRenew ?? null,
        },
        counts: {
          stores: storeCountByTenant.get(tenant._id.toString()) ?? 0,
          members: memberCountByTenant.get(tenant._id.toString()) ?? 0,
        },
      };
    }),
    total,
    page: query.page,
    limit: query.limit,
  };
};

export const getBusinessDetail = async (tenantId: string) => {
  const id = new Types.ObjectId(tenantId);
  const tenant = await tenantModel.findById(id).lean();
  if (!tenant) return null;

  const [
    owner,
    subscription,
    members,
    storesTotal,
    storesActive,
    products,
    customers,
    invoices,
    pendingPayments,
    recentPayments,
    recentAudit,
    latestVerification,
  ] = await Promise.all([
    tenant.owner
      ? authUserModel
          .findById(tenant.owner)
          .select(
            "name email phone emailVerified isSuspended twoFactorEnabled lastLoginAt createdAt",
          )
          .lean()
      : null,
    Subscription.findOne({ tenant: id }).lean(),
    memberModel.find({ organizationId: id }).sort({ createdAt: 1 }).lean(),
    Store.countDocuments({ tenantId: id }),
    Store.countDocuments({ tenantId: id, archivedAt: null }),
    Product.countDocuments({ tenantId: id }),
    Customer.countDocuments({ tenantId: id }),
    Invoice.countDocuments({ tenantId: id }),
    Payment.countDocuments({ tenantId: id, status: "pending" }),
    SubscriptionPayment.find({ tenant: id })
      .sort({ createdAt: -1 })
      .limit(10)
      .select("reference planId amount currency status paidAt periodEnd createdAt")
      .lean(),
    listTenantAudit(tenantId, { page: 1, limit: 5 }),
    verificationSubmissionModel
      .findOne({ tenantId: id })
      .sort({ createdAt: -1, _id: -1 })
      .select(
        "idType idLast4 status active failureReason provider providerReference submittedAt failedAt reviewedAt reviewerRole reviewReason",
      )
      .lean(),
  ]);

  const memberUserIds = members.map((member) => member.userId);
  const [memberUsers, suspendedByUser] = await Promise.all([
    memberUserIds.length > 0
      ? authUserModel
          .find({ _id: { $in: memberUserIds } })
          .select("name email")
          .lean()
      : [],
    tenant.suspendedBy
      ? authUserModel.findById(tenant.suspendedBy).select("name").lean()
      : null,
  ]);
  const userById = new Map(
    memberUsers.map((user) => [user._id.toString(), user]),
  );

  const tenantSummary = { id: tenant._id.toString(), name: tenant.name };

  return {
    business: {
      id: tenant._id.toString(),
      name: tenant.name,
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt,
      isActive: tenant.isActive,
      status: businessStanding(tenant),
      suspendedAt: tenant.suspendedAt ?? null,
      suspendedReason: tenant.suspendedReason ?? null,
      suspendedBy: tenant.suspendedBy
        ? {
            id: tenant.suspendedBy.toString(),
            name: suspendedByUser?.name ?? "Former staff member",
          }
        : null,
      paymentsSuspendedAt: tenant.paymentsSuspendedAt ?? null,
      paymentsSuspendedReason: tenant.paymentsSuspendedReason ?? null,
      lostChargebackCount: tenant.lostChargebackCount ?? 0,
      aiEnabled: tenant.aiEnabled ?? false,
    },
    owner: owner
      ? {
          id: owner._id.toString(),
          name: owner.name,
          email: owner.email,
          phone: owner.phone ?? "",
          emailVerified: owner.emailVerified ?? false,
          isSuspended: owner.isSuspended ?? false,
          twoFactorEnabled: owner.twoFactorEnabled ?? false,
          lastLoginAt: owner.lastLoginAt ?? null,
          createdAt: owner.createdAt,
        }
      : null,
    team: members.map((member) => {
      const user = userById.get(member.userId.toString());
      return {
        id: member._id.toString(),
        userId: member.userId.toString(),
        name: user?.name ?? "Former team member",
        email: user?.email ?? "",
        role: member.role,
        status: member.status,
        joinedAt: member.createdAt,
      };
    }),
    subscription: subscription
      ? {
          status: subscription.status,
          planId: subscription.planId,
          provider: subscription.provider,
          currentPeriodEnd: subscription.currentPeriodEnd ?? null,
          trialStartedAt: subscription.trialStartedAt ?? null,
          trialEndsAt: subscription.trialEndsAt ?? null,
          willRenew: subscription.willRenew ?? false,
          cancelledAt: subscription.cancelledAt ?? null,
          providerSubscriptionCodePresent: Boolean(
            subscription.providerSubscriptionCode,
          ),
          providerCustomerCodePresent: Boolean(
            subscription.providerCustomerCode,
          ),
        }
      : null,
    counts: {
      stores: { total: storesTotal, active: storesActive },
      products,
      customers,
      invoices,
      pendingPayments,
    },
    recentPayments: recentPayments.map((payment) => ({
      id: payment._id.toString(),
      reference: payment.reference,
      planId: payment.planId,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      paidAt: payment.paidAt ?? null,
      periodEnd: payment.periodEnd ?? null,
      createdAt: payment.createdAt,
    })),
    recentActivity: recentAudit.items.map((item) => ({
      ...item,
      tenant: tenantSummary,
    })),
    verification: {
      ...tenantVerificationSummary(tenant),
      latestSubmission: latestVerification
        ? {
            id: latestVerification._id.toString(),
            idType: latestVerification.idType,
            idLast4: latestVerification.idLast4,
            status: latestVerification.status,
            failureReason: latestVerification.failureReason ?? null,
            provider: latestVerification.provider,
            providerReference: latestVerification.providerReference ?? null,
            submittedAt: latestVerification.submittedAt,
            failedAt: latestVerification.failedAt ?? null,
            reviewedAt: latestVerification.reviewedAt ?? null,
            reviewerRole: latestVerification.reviewerRole ?? null,
            reviewReason: latestVerification.reviewReason ?? null,
          }
        : null,
    },
  };
};
