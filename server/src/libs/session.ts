import type { Response } from "express";
import authSessionModel from "../models/auth-session.model.js";

/**
 * Copies the cookies Better Auth set on an API response onto the Express
 * response. Needed when an `auth.api.*` call is made from our own controller
 * instead of through the `/api/auth` handler.
 */
export const forwardAuthCookies = (
  res: Response,
  authResponse: globalThis.Response,
): void => {
  const headers = authResponse.headers as Headers & {
    getSetCookie?: () => string[];
  };
  for (const cookie of headers.getSetCookie?.() ?? []) {
    res.append("Set-Cookie", cookie);
  }
};

/**
 * Delete every stored session for a user. Called after a password reset or
 * account deletion so a stolen cookie cannot outlive the credential change.
 */
export const destroyUserSessions = async (userId: string): Promise<number> => {
  const result = await authSessionModel.deleteMany({ userId });
  return result.deletedCount ?? 0;
};

/**
 * Delete every stored session belonging to a business, matched by active
 * organization or by any of the supplied user IDs. Used when a whole tenant is
 * deleted so no member keeps a cookie pointing at a business that is gone.
 */
export const destroyTenantSessions = async (
  tenantId: string,
  userIds: string[] = [],
): Promise<void> => {
  const filters: Record<string, unknown>[] = [
    { activeOrganizationId: tenantId },
  ];
  if (userIds.length > 0) filters.push({ userId: { $in: userIds } });

  await authSessionModel.deleteMany({ $or: filters });
};
