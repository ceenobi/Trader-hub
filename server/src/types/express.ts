import type { UserRole } from "./auth.js";
import type { TenantRole } from "./tenant.js";

/**
 * The request-scoped auth context. It replaced express-session's `req.session`
 * when auth moved to Better Auth; only the fields the app actually reads are
 * kept, so route code didn't need to change.
 */
export type AuthSessionData = {
  userId?: string;
  role?: UserRole;
  tenantId?: string;
  tenantRole?: TenantRole;
};

declare global {
  namespace Express {
    interface Request {
      session: AuthSessionData;
      auth?: {
        user: {
          id: string;
          name: string;
          email: string;
          emailVerified: boolean;
          role?: string;
          isOnboarded?: boolean;
          isSuspended?: boolean;
        };
        session: {
          id: string;
          activeOrganizationId?: string | null;
        };
      };
    }
  }
}

export {};
