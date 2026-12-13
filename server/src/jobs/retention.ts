import { Types } from "mongoose";
import logger from "../config/logger.js";
import EmailQueue from "../models/email.model.js";
import authUserModel from "../models/auth-user.model.js";
import invitationModel from "../models/invitation.model.js";
import memberModel from "../models/member.model.js";
import notificationModel from "../models/notification.model.js";
import {
  deleteTenantData,
  deleteUserOnly,
} from "../services/account.service.js";

/**
 * Accounts that never verify their email are removed after this many days.
 * Failed email records are kept for the same period for troubleshooting.
 * Kept in sync with the retention statement in PRIVACY.md.
 */
export const UNVERIFIED_ACCOUNT_TTL_DAYS = 30;
export const NOTIFICATION_TTL_DAYS = 90;

type RetentionResult = {
  deletedUsers: number;
  deletedTenants: number;
  expiredInvites: number;
  deletedEmails: number;
  deletedNotifications: number;
  skipped: number;
};

/**
 * Enforce the documented PII retention rules:
 * - unverified accounts older than 30 days are deleted;
 * - invitations that are past their expiry and were never accepted are deleted;
 * - failed email records and emails stuck mid-send older than 30 days are
 *   deleted.
 *
 * A stale owner is only removed when no other active member belongs to the
 * business; otherwise the record is left for an operator to review rather than
 * silently deleting a business someone still uses.
 */
export const purgeStaleAccounts = async (): Promise<RetentionResult> => {
  const result: RetentionResult = {
    deletedUsers: 0,
    deletedTenants: 0,
    expiredInvites: 0,
    deletedEmails: 0,
    deletedNotifications: 0,
    skipped: 0,
  };

  try {
    const cutoff = new Date(
      Date.now() - UNVERIFIED_ACCOUNT_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    const staleUsers = await authUserModel
      .find({ emailVerified: false, createdAt: { $lt: cutoff } })
      .select("_id email")
      .lean();

    for (const user of staleUsers) {
      const member = await memberModel
        .findOne({ userId: user._id.toString() })
        .lean();

      if (member?.role === "owner") {
        const otherActiveMembers = await memberModel.countDocuments({
          organizationId: member.organizationId,
          userId: { $ne: user._id.toString() },
          status: "active",
        });

        if (otherActiveMembers > 0) {
          result.skipped++;
          logger.warn(
            { userId: user._id, tenantId: member.organizationId },
            "Retention: unverified owner still has active members; skipped",
          );
          continue;
        }

        const { deletedUsers } = await deleteTenantData(
          new Types.ObjectId(member.organizationId),
        );
        result.deletedTenants++;
        result.deletedUsers += deletedUsers;
        continue;
      }

      await deleteUserOnly({ _id: user._id, email: user.email });
      result.deletedUsers++;
    }

    // Any invite that expired without being accepted is dead data, whether it
    // is still pending or was already canceled. Accepted invites stay as
    // history for the business.
    const expiredInvites = await invitationModel.deleteMany({
      status: { $in: ["pending", "canceled"] },
      expiresAt: { $lt: new Date() },
    });
    result.expiredInvites = expiredInvites.deletedCount ?? 0;

    // Sent emails are deleted at send time; failed ones keep recipient
    // addresses and message bodies, and a crash mid-send leaves rows stuck in
    // "sending" that no worker will ever reclaim. Both must not live forever.
    const staleEmails = await EmailQueue.deleteMany({
      status: { $in: ["failed", "sending"] },
      updatedAt: { $lt: cutoff },
    });
    result.deletedEmails = staleEmails.deletedCount ?? 0;

    // In-app notifications are history, not records; 90 days is plenty.
    const notificationCutoff = new Date(
      Date.now() - NOTIFICATION_TTL_DAYS * 24 * 60 * 60 * 1000,
    );
    const staleNotifications = await notificationModel.deleteMany({
      createdAt: { $lt: notificationCutoff },
    });
    result.deletedNotifications = staleNotifications.deletedCount ?? 0;

    logger.info(result, "Retention sweep complete");
    return result;
  } catch (error) {
    logger.error({ err: error }, "Retention sweep failed");
    return result;
  }
};
