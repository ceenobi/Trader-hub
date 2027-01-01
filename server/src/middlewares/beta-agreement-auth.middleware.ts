import type { NextFunction, Request, Response } from "express";
import { env } from "../config/keys.js";
import {
  BETA_AGREEMENT_REQUIRED_MESSAGE,
  resolveBetaAgreement,
  type ActiveBetaAgreement,
} from "../libs/beta-agreement.js";

/**
 * Guards Better Auth's own HTTP routes before the request reaches its handler.
 *
 * - Ownashop never uses Better Auth's organization plugin endpoints; they are
 *   blocked so invitations and memberships can only change through
 *   `/v1/invites` and `/v1/tenant` (beta consent, store scoping, audit).
 * - While the beta agreement gate is active, every direct Better Auth path
 *   that could create an account or bypass registration consent is refused.
 *   The app's own flows call `auth.api.*` server-side, not these HTTP routes.
 */
const ORGANIZATION_PREFIX = "/api/auth/organization";

const ACTIVE_GATE_BLOCKED_PATHS = new Set([
  "/api/auth/sign-up/email",
  "/api/auth/sign-in/email-otp",
  "/api/auth/email-otp/send-verification-otp",
  "/api/auth/sign-in/social",
]);

const normalizeAuthPath = (originalUrl: string): string => {
  const pathname = originalUrl.split("?")[0] ?? "";
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Malformed escape sequences stay as-is and will not match a route.
  }
  const collapsed = decoded.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  try {
    // Resolve dot segments the way the URL parser will before Better Auth
    // matches the route (e.g. /api/auth/x/../sign-up/email).
    return new URL(collapsed || "/", "http://guard.invalid").pathname
      .replace(/\/{2,}/g, "/")
      .replace(/\/+$/, "")
      .toLowerCase();
  } catch {
    return collapsed.replace(/\/+$/, "").toLowerCase();
  }
};

const reject = (res: Response, message: string): void => {
  res.set("Cache-Control", "no-store");
  res.status(403).json({
    success: false,
    message,
  });
};

export const createBetaAgreementAuthGuard = (
  getActiveAgreement: () => ActiveBetaAgreement = () =>
    resolveBetaAgreement(env.BETA_AGREEMENT_VERSION),
) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const path = normalizeAuthPath(req.originalUrl);

    if (
      path === ORGANIZATION_PREFIX ||
      path.startsWith(`${ORGANIZATION_PREFIX}/`)
    ) {
      return reject(res, "Use Ownashop's team and invitation endpoints.");
    }

    const method = req.method.toUpperCase();
    const blockedWhileActive =
      (method === "POST" && ACTIVE_GATE_BLOCKED_PATHS.has(path)) ||
      (path.startsWith("/api/auth/callback/") &&
        (method === "GET" || method === "POST"));

    if (blockedWhileActive && getActiveAgreement().enabled) {
      return reject(res, BETA_AGREEMENT_REQUIRED_MESSAGE);
    }

    next();
  };
};
