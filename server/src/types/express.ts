import type { UserRole } from "./auth.js";
import type { TenantRole } from "./tenant.js";
import type {} from "express-session";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    role?: UserRole;
    tenantId?: string;
    tenantRole?: TenantRole;
  }
}

export {};
