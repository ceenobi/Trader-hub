import { Types } from "mongoose";
import { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { UserRole } from "../types/auth.js";
import type { TenantRole } from "../types/tenant.js";
import { sendErrorResponse } from "../libs/response-handlers.js";
import { env } from "../config/keys.js";
import { Receiver } from "@upstash/qstash";
import { auth } from "../config/auth.js";
import authUserModel from "../models/auth-user.model.js";
import tenantModel from "../models/tenant.model.js";
import { destroyTenantSessions, destroyUserSessions } from "../libs/session.js";
import memberModel from "../models/member.model.js";
import storeModel from "../models/store.model.js";
import { getTenantSubscription } from "../services/subscription.service.js";
import { canWriteWithSubscription } from "../libs/subscription-access.js";
import { timingSafeStringEqual } from "../libs/utils.js";
import {
  ADMIN_2FA_REQUIRED_CODE,
  ADMIN_2FA_REQUIRED_MESSAGE,
  ADMIN_ACCESS_DENIED_MESSAGE,
  ADMIN_SUPER_ADMIN_REQUIRED_CODE,
  ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE,
  GENERIC_ACCESS_DENIED_MESSAGE,
} from "../libs/auth-messages.js";
import { isStaffRole } from "../types/auth.js";
import { getSignInBlock, isTenantSuspended } from "../services/account-access.service.js";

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
        /**
         * Locations this member may access. `null` means all locations (the
         * owner); an array limits every query and write to those store ids.
         */
        storeIds: string[] | null;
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

type FreshUser = {
  _id: Types.ObjectId;
  role?: UserRole;
  isSuspended?: boolean;
  name: string;
  email: string;
  emailVerified: boolean;
  isOnboarded?: boolean;
  twoFactorEnabled?: boolean;
};

const respond = (
  res: Response,
  status: number,
  message: string,
  details?: unknown,
) => {
  sendErrorResponse(res, status, message, details);
};

export const verifySession = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authSession = req.auth ?? (await getRequestAuthSession(req));
    if (!authSession) {
      return respond(res, 401, "Access denied. Please log in.");
    }

    const freshUser = (await authUserModel
      .findById(authSession.user.id)
      .select("role isSuspended name email emailVerified isOnboarded twoFactorEnabled")
      .lean()) as FreshUser | null;
    if (!freshUser) {
      return respond(res, 401, "Access denied. Please log in.");
    }

    const freshRole = (freshUser.role as UserRole | undefined) ?? "user";
    const userId = freshUser._id.toString();
    req.auth = {
      ...authSession,
      user: {
        ...authSession.user,
        name: freshUser.name,
        email: freshUser.email,
        emailVerified: freshUser.emailVerified,
        role: freshRole,
        isOnboarded: freshUser.isOnboarded ?? false,
        isSuspended: freshUser.isSuspended === true,
      },
    } as Request["auth"];
    req.session = {
      ...(req.session ?? {}),
      userId,
      role: freshRole,
    };
    req.user = {
      _id: userId,
      role: freshRole,
      fullname: freshUser.name,
      email: freshUser.email,
      emailVerified: freshUser.emailVerified,
      isOnboarded: freshUser.isOnboarded ?? false,
    };

    const block = await getSignInBlock(userId);
    if (block.blocked) {
      return respond(res, 403, GENERIC_ACCESS_DENIED_MESSAGE);
    }

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Same authentication/refresh as `verifySession`, without the block check.
 * Used only by logout so a blocked user can clear their own cookie.
 */
export const verifySessionAllowingBlocked = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authSession = req.auth ?? (await getRequestAuthSession(req));
    if (!authSession) {
      return respond(res, 401, "Access denied. Please log in.");
    }
    const freshUser = (await authUserModel
      .findById(authSession.user.id)
      .select("role name email emailVerified isOnboarded isSuspended")
      .lean()) as FreshUser | null;
    if (!freshUser) {
      return respond(res, 401, "Access denied. Please log in.");
    }
    const freshRole = (freshUser.role as UserRole | undefined) ?? "user";
    const userId = freshUser._id.toString();
    req.session = {
      ...(req.session ?? {}),
      userId,
      role: freshRole,
    };
    req.user = {
      _id: userId,
      role: freshRole,
      fullname: freshUser.name,
      email: freshUser.email,
      emailVerified: freshUser.emailVerified,
      isOnboarded: freshUser.isOnboarded ?? false,
    };
    next();
  } catch (error) {
    next(error);
  }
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

  // Second, independent suspension check: covers session refresh races and
  // any route that reads tenant state. Distinct from paymentsSuspendedAt.
  if (await isTenantSuspended(tenantId)) {
    return sendErrorResponse(res, 403, GENERIC_ACCESS_DENIED_MESSAGE);
  }

  // Resolve the location scope fresh on every request so reassignment takes
  // effect on the next click. Owners are always unrestricted; legacy members
  // without `storeIds` fall back to every active location until backfilled.
  let storeIds: string[] | null = null;
  if (member.role !== "owner") {
    if (Array.isArray(member.storeIds)) {
      storeIds = member.storeIds.map((id) => id.toString());
    } else {
      const stores = await storeModel
        .find({
          tenantId: member.organizationId,
          archivedAt: { $exists: false },
        })
        .select("_id")
        .lean();
      storeIds = stores.map((store) => store._id.toString());
    }
  }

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
  req.tenant = { id: tenantId, role: member.role, storeIds };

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

/**
 * The single authoritative guard for platform staff routes and `/v1/auth/users`.
 * Every request reads the user and membership fresh from MongoDB, so role
 * changes, suspension, 2FA changes and accidental tenant membership all take
 * effect on the next request regardless of session age.
 */
export const requireAdminCapability = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const userId = req.session?.userId;
  if (!userId) {
    return sendErrorResponse(res, 401, "Access denied. Please log in.");
  }

  try {
    const user = await authUserModel
      .findById(userId)
      .select("role isSuspended twoFactorEnabled name email emailVerified isOnboarded")
      .lean();
    if (!user || !isStaffRole(user.role) || user.isSuspended === true) {
      return sendErrorResponse(res, 403, ADMIN_ACCESS_DENIED_MESSAGE);
    }

    // Staff accounts never belong to a business: any member row (active or
    // removed) revokes admin capability.
    const hasMemberRow = await memberModel.exists({ userId });
    if (hasMemberRow) {
      return sendErrorResponse(res, 403, ADMIN_ACCESS_DENIED_MESSAGE);
    }

    if (user.twoFactorEnabled !== true) {
      return sendErrorResponse(res, 403, ADMIN_2FA_REQUIRED_MESSAGE, {
        code: ADMIN_2FA_REQUIRED_CODE,
      });
    }

    const freshRole = user.role as UserRole;
    req.session = { ...req.session, userId, role: freshRole };
    req.user = {
      _id: user._id.toString(),
      role: freshRole,
      fullname: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      isOnboarded: user.isOnboarded ?? false,
    };
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Phase 2 business controls require the higher staff tier. Runs after
 * `requireAdminCapability`, which has already refreshed `req.session.role`
 * from MongoDB on this request; do not trust any older client state.
 */
export const requireSuperAdminCapability = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  if (req.session?.role !== "super_admin") {
    return sendErrorResponse(res, 403, ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE, {
      code: ADMIN_SUPER_ADMIN_REQUIRED_CODE,
    });
  }
  next();
};

/** Verify the scheduled-job secret (cron endpoints) */
// - `x-cron-secret` for manual runs and any external scheduler.
// - a QStash signature, so a QStash schedule needs no shared secret. The
//   signature covers the body and (when the URL is passed) the endpoint, and
//   is valid for 5 minutes; a replay only re-runs an idempotent cron.
let qstashReceiver: Receiver | null = null;
const getQstashReceiver = (): Receiver | null => {
  if (!env.QSTASH_CURRENT_SIGNING_KEY || !env.QSTASH_NEXT_SIGNING_KEY) {
    return null;
  }
  qstashReceiver ??= new Receiver({
    currentSigningKey: env.QSTASH_CURRENT_SIGNING_KEY,
    nextSigningKey: env.QSTASH_NEXT_SIGNING_KEY,
  });
  return qstashReceiver;
};

export const verifyCronSecret = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const header = req.headers["x-cron-secret"];
  const cronSecret = Array.isArray(header) ? header[0] : header;
  if (cronSecret && timingSafeStringEqual(cronSecret, env.CRON_SECRET)) {
    return next();
  }

  const signature = req.headers["upstash-signature"];
  const receiver = getQstashReceiver();
  if (typeof signature === "string" && receiver) {
    // Rebuild the public URL QStash published to, not the internal one the
    // proxy forwards (x-forwarded-proto is https on Render).
    const proto = req.get("x-forwarded-proto") ?? req.protocol;
    const url = `${proto}://${req.get("host")}${req.originalUrl}`;
    try {
      // GET requests have no body; QStash signs the empty body.
      await receiver.verify({ signature, body: "", url });
      return next();
    } catch {
      // Fall through to the 401 below.
    }
  }

  return sendErrorResponse(
    res,
    401,
    "Unauthorized: invalid or missing CRON_SECRET",
  );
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
