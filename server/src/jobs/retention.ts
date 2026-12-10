import logger from "../config/logger.js";
import EmailQueue from "../models/email.model.js";
import tenantInviteModel from "../models/tenant-invite.model.js";
import userModel from "../models/user.model.js";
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

type RetentionResult = {
  deletedUsers: number;
  deletedTenants: number;
  expiredInvites: number;
  deletedEmails: number;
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
    skipped: 0,
  };

  try {
    const cutoff = new Date(
      Date.now() - UNVERIFIED_ACCOUNT_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    const staleUsers = await userModel
      .find({ emailVerified: false, createdAt: { $lt: cutoff } })
      .select("_id email tenantId tenantRole")
      .lean();

    for (const user of staleUsers) {
      if (user.tenantRole === "owner") {
        const otherActiveMembers = await userModel.countDocuments({
          tenantId: user.tenantId,
          _id: { $ne: user._id },
          membershipStatus: "active",
        });

        if (otherActiveMembers > 0) {
          result.skipped++;
          logger.warn(
            { userId: user._id, tenantId: user.tenantId },
            "Retention: unverified owner still has active members; skipped",
          );
          continue;
        }

        const { deletedUsers } = await deleteTenantData(user.tenantId);
        result.deletedTenants++;
        result.deletedUsers += deletedUsers;
        continue;
      }

      await deleteUserOnly({
        _id: user._id,
        email: user.email,
        tenantId: user.tenantId,
      });
      result.deletedUsers++;
    }

    // Any invite that expired without being accepted is dead data, whether the
    // lazy status flip already marked it "expired" or it is still "pending".
    // Revoked invites are equally unusable and are purged on the same schedule.
    const expiredInvites = await tenantInviteModel.deleteMany({
      status: { $in: ["pending", "expired", "revoked"] },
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

    logger.info(result, "Retention sweep complete");
    return result;
  } catch (error) {
    logger.error({ err: error }, "Retention sweep failed");
    return result;
  }
};
