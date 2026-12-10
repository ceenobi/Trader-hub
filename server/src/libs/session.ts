import type { Request } from "express";
import mongoose from "mongoose";

// Kept in sync with `createSessionStore()` in config/session.ts.
const SESSION_COLLECTION = "sessions";

export const regenerateSession = (req: Request): Promise<void> =>
  new Promise((resolve, reject) => {
    req.session.regenerate((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });

export const saveSession = (req: Request): Promise<void> =>
  new Promise((resolve, reject) => {
    req.session.save((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });

/**
 * Delete every stored session for a user. Called after a password reset or
 * account deletion so a stolen cookie cannot outlive the credential change.
 *
 * connect-mongo stores the session payload under `session` (we disable
 * stringification), so a nested-field query matches every device.
 */
export const destroyUserSessions = async (userId: string): Promise<void> => {
  await mongoose.connection
    .collection(SESSION_COLLECTION)
    .deleteMany({ "session.userId": userId });
};

/**
 * Delete every stored session belonging to a business, matched by tenant or by
 * any of the supplied user IDs. Used when a whole tenant is deleted so no
 * member keeps a cookie pointing at a business that no longer exists.
 */
export const destroyTenantSessions = async (
  tenantId: string,
  userIds: string[] = [],
): Promise<void> => {
  const filters: Record<string, unknown>[] = [{ "session.tenantId": tenantId }];
  if (userIds.length > 0) filters.push({ "session.userId": { $in: userIds } });

  await mongoose.connection
    .collection(SESSION_COLLECTION)
    .deleteMany({ $or: filters });
};
