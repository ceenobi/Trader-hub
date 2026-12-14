import { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { UserRole } from "../types/auth.js";
import type { TenantRole } from "../types/tenant.js";
import { sendErrorResponse } from "../libs/response-handlers.js";
import { env } from "../config/keys.js";
import { auth } from "../config/auth.js";
import memberModel from "../models/member.model.js";
import { getTenantSubscription } from "../services/subscription.service.js";
import { canWriteWithSubscription } from "../libs/subscription-access.js";
import { timingSafeStringEqual } from "../libs/utils.js";

declare global {
  namespace Express {
    interface Request {
      user?: {
        _id: string;
        role: UserRole;
        tenantId?: string;
        tenantRole?: TenantRole;
        fullname: string;
        email: string;
        emailVerified?: boolean;
        isOnboarded?: boolean;
      };
      tenant?: {
        id: string;
        role: TenantRole;
      };
    }
  }
}

/**
 * Reads the Better Auth session from the request cookie. Nothing is trusted
 * from the cookie beyond its signed contents; Better Auth validates it against
 * the session store on every call.
 */
export const getRequestAuthSession = (req: Request) =>
  auth.api.getSession({ headers: fromNodeHeaders(req.headers) });

/**
 * Resolves the session once per request, before the rate limiter, so limits
 * can be keyed by user instead of the shared client IP. `verifySession` reuses
 * this result instead of querying again.
 */
export const attachAuthSession = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authSession = await getRequestAuthSession(req);
    if (authSession) {
      req.auth = authSession as Request["auth"];
      req.session = {
        userId: authSession.user.id,
        role: (authSession.user.role as UserRole | undefined) ?? "user",
      };
    } else {
      req.session = {};
    }
  } catch {
    // A failed lookup falls back to an anonymous request; the route's
    // verifySession will surface a real error if it still cannot resolve.
    req.session = {};
  }
  next();
};

export const verifySession = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authSession = req.auth ?? (await getRequestAuthSession(req));
  if (!authSession) {
    sendErrorResponse(res, 401, "Access denied. Please log in.");
    return;
  }

  req.auth = authSession as Request["auth"];
  req.session = {
    ...(req.session ?? {}),
    userId: authSession.user.id,
    role: (authSession.user.role as UserRole | undefined) ?? "user",
  };
  req.user = {
    _id: authSession.user.id,
    role: req.session.role ?? "user",
    fullname: authSession.user.name,
    email: authSession.user.email,
    emailVerified: authSession.user.emailVerified,
    isOnboarded:
      (authSession.user as { isOnboarded?: boolean }).isOnboarded ?? false,
  };

  next();
};

/**
 * Resolve the caller's tenant on every tenant-scoped request. Reading the
 * membership from the database (instead of trusting the session) makes role
 * changes and member removals take effect immediately.
 */
export const requireTenant = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const userId = req.session?.userId;
  if (!userId) {
    sendErrorResponse(res, 401, "Access denied. Please log in.");
    return;
  }

  // One business per user today; the active organization wins if that ever
  // changes.
  const activeOrganizationId = req.auth?.session?.activeOrganizationId;
  const member = await memberModel.findOne({
    userId,
    ...(activeOrganizationId && { organizationId: activeOrganizationId }),
  });

  if (!member) {
    sendErrorResponse(res, 401, "User session is no longer valid.");
    return;
  }

  if (member.status === "removed") {
    sendErrorResponse(
      res,
      403,
      "Your access to this business has been removed. Ask an owner to invite you again.",
    );
    return;
  }

  const tenantId = member.organizationId.toString();
  req.session = {
    ...req.session,
    tenantId,
    tenantRole: member.role,
  };
  req.user = {
    ...(req.user ?? {
      _id: userId,
      role: req.session.role ?? "user",
      fullname: "",
      email: "",
    }),
    tenantId,
    tenantRole: member.role,
  };
  req.tenant = { id: tenantId, role: member.role };

  next();
};

export const requireTenantRole = (...allowedRoles: TenantRole[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.tenant || !allowedRoles.includes(req.tenant.role)) {
      return sendErrorResponse(
        res,
        403,
        "Access denied. Your team role does not allow this action.",
      );
    }

    next();
  };
};

export const requireVerifiedEmail = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const userId = req.session?.userId;
  if (!userId) {
    sendErrorResponse(res, 401, "Access denied. Please log in.");
    return;
  }

  const emailVerified =
    req.auth?.user?.emailVerified ??
    (await auth.api.getSession({ headers: fromNodeHeaders(req.headers) }))
      ?.user.emailVerified;
  if (!emailVerified) {
    sendErrorResponse(
      res,
      403,
      "Verify your email address before continuing.",
    );
    return;
  }

  next();
};

export const requireRole = (
  ...allowedRoles: Array<UserRole | "all">
) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const role = req.session?.role ?? "user";

    if (allowedRoles.includes("all") || allowedRoles.includes(role)) {
      return next();
    }

    return sendErrorResponse(res, 403, "Access denied. Insufficient permissions.");
  };
};

export const requireAdmin = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const role = req.session?.role ?? "user";
  if (role === "admin" || role === "super_admin") {
    return next();
  }

  return sendErrorResponse(res, 403, "Access denied. Admin access required.");
};

// Verify the scheduled-job secret (cron endpoints)
export const verifyCronSecret = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const header = req.headers["x-cron-secret"];
  const cronSecret = Array.isArray(header) ? header[0] : header;
  if (!cronSecret || !timingSafeStringEqual(cronSecret, env.CRON_SECRET)) {
    return sendErrorResponse(
      res,
      401,
      "Unauthorized: invalid or missing CRON_SECRET",
    );
  }
  next();
};

/**
 * Product/inventory writes require a live subscription. Reads stay open so an
 * expired tenant can still view their information, per the PRD.
 */
export const requireActiveSubscription = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const tenant = req.tenant;
  if (!tenant) {
    return sendErrorResponse(res, 401, "Access denied. Please log in.");
  }

  try {
    const subscription = await getTenantSubscription(tenant.id);
    if (!canWriteWithSubscription(subscription.status, req.user?.isOnboarded)) {
      return sendErrorResponse(
        res,
        403,
        "Your subscription is no longer active. Renew it to make changes.",
      );
    }
    next();
  } catch (error) {
    next(error);
  }
};
