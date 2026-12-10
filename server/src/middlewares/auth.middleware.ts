import { NextFunction, Request, Response } from "express";
import { UserRole } from "../types/auth.js";
import type { TenantRole } from "../types/tenant.js";
import { sendErrorResponse } from "../libs/response-handlers.js";
import { env } from "../config/keys.js";
import userModel from "../models/user.model.js";
import { getTenantSubscription } from "../services/subscription.service.js";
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
        isOnboarded?: string;
      };
      tenant?: {
        id: string;
        role: TenantRole;
      };
    }
  }
}

export const verifySession = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (!req.session?.userId) {
    return sendErrorResponse(res, 401, "Access denied. Please log in.");
  }

  req.user = {
    _id: req.session.userId,
    role: req.session.role ?? "user",
    tenantId: req.session.tenantId,
    tenantRole: req.session.tenantRole,
    fullname: "",
    email: "",
    isOnboarded: "",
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

  const user = await userModel
    .findById(userId)
    .select("tenantId tenantRole membershipStatus")
    .lean();

  if (!user) {
    sendErrorResponse(res, 401, "User session is no longer valid.");
    return;
  }

  if (user.membershipStatus === "removed") {
    sendErrorResponse(
      res,
      403,
      "Your access to this business has been removed. Ask an owner to invite you again.",
    );
    return;
  }

  if (!user.tenantId) {
    sendErrorResponse(
      res,
      403,
      "Your account is not linked to a business. Please contact support.",
    );
    return;
  }

  const tenantId = user.tenantId.toString();
  req.session.tenantId = tenantId;
  req.session.tenantRole = user.tenantRole;
  req.user = {
    ...(req.user ?? {
      _id: userId,
      role: req.session.role ?? "user",
      fullname: "",
      email: "",
    }),
    tenantId,
    tenantRole: user.tenantRole,
  };
  req.tenant = { id: tenantId, role: user.tenantRole };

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

  const user = await userModel.findById(userId).select("emailVerified").lean();
  if (!user) {
    sendErrorResponse(res, 401, "User session is no longer valid.");
    return;
  }

  if (!user.emailVerified) {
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
    const allowed = ["trialing", "active", "non_renewing", "past_due"];
    if (!allowed.includes(subscription.status)) {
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
