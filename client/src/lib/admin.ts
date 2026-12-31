import { ADMIN_VERIFICATION_STATUS_FILTERS } from "@/lib/kyc";
import type {
  AdminSubscriptionStatus,
  AdminVerificationFilters,
  AdminVerificationReviewAction,
  AuditGroupId,
  BillingPlanId,
  BusinessStanding,
  IUser,
  WebhookOutcome,
} from "@/types";

/** Roles that may enter the admin portal. Mirrors server `STAFF_ROLES`. */
export const STAFF_ROLES = ["admin", "super_admin"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  admin: "Admin",
  super_admin: "Super admin",
};

export const STAFF_STATUSES = ["active", "suspended"] as const;
export type StaffStatus = (typeof STAFF_STATUSES)[number];

export const STAFF_STATUS_LABELS: Record<StaffStatus, string> = {
  active: "Active",
  suspended: "Suspended",
};

export const isStaffRole = (
  role: string | null | undefined,
): role is StaffRole => role === "admin" || role === "super_admin";

/** Mirrors server `ADMIN_ACCESS_DENIED_MESSAGE`. */
export const ADMIN_ACCESS_DENIED_MESSAGE =
  "Access denied. Admin access required.";

export const BUSINESS_STANDINGS: readonly BusinessStanding[] = [
  "active",
  "suspended",
  "payments_paused",
];

export const BUSINESS_STANDING_LABELS: Record<BusinessStanding, string> = {
  active: "Active",
  suspended: "Suspended",
  payments_paused: "Payments paused",
};

export const ADMIN_SUBSCRIPTION_STATUSES: readonly AdminSubscriptionStatus[] = [
  "pending",
  "trialing",
  "active",
  "past_due",
  "non_renewing",
  "expired",
];

export const SUBSCRIPTION_STATUS_LABELS: Record<AdminSubscriptionStatus, string> =
  {
    pending: "Pending",
    trialing: "Trialing",
    active: "Active",
    past_due: "Past due",
    non_renewing: "Non-renewing",
    expired: "Expired",
  };

export const WEBHOOK_OUTCOMES: readonly WebhookOutcome[] = [
  "applied",
  "duplicate",
  "ignored",
  "mismatch",
  "error",
];

export const WEBHOOK_OUTCOME_LABELS: Record<WebhookOutcome, string> = {
  applied: "Applied",
  duplicate: "Duplicate",
  ignored: "Ignored",
  mismatch: "Mismatch",
  error: "Error",
};

export const PLAN_LABELS: Record<BillingPlanId, string> = {
  monthly: "Monthly",
  "six-months": "Every 6 months",
  annual: "Yearly",
};

export const AUDIT_GROUPS: readonly AuditGroupId[] = [
  "auth",
  "access",
  "catalogue",
  "money",
  "settings",
  "platform",
];

export const AUDIT_GROUP_LABELS: Record<AuditGroupId, string> = {
  auth: "Sign-in and security",
  access: "Team access",
  catalogue: "Products and customers",
  money: "Invoices and payments",
  settings: "Business settings",
  platform: "Ownashop support",
};

export const AUDIT_ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  staff: "Staff",
  admin: "Ownashop admin",
  super_admin: "Ownashop super admin",
  system: "System",
  anonymous: "Not signed in",
};

/** Page sizes the shared DataTable pagination can display. */
export const ADMIN_PAGE_SIZES = [5, 10, 20, 50] as const;
export type AdminPageSize = (typeof ADMIN_PAGE_SIZES)[number];
export const DEFAULT_ADMIN_LIMIT: AdminPageSize = 20;

const MAX_PAGE = 1_000_000;
const TENANT_ID_RE = /^[a-f\d]{24}$/i;
const DATE_INPUT_RE = /^\d{4}-\d{2}-\d{2}$/;

const hasControlCharacters = (value: string): boolean =>
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f]/.test(value);

/**
 * Only same-origin admin paths are valid post-login destinations. Anything
 * else (protocol-relative, other routes, login/2FA loops) falls back to
 * `/admin`.
 */
export const safeAdminRedirect = (value: string | null | undefined): string => {
  if (!value) return "/admin";
  const trimmed = value.trim();
  if (!trimmed.startsWith("/admin")) return "/admin";
  if (hasControlCharacters(trimmed) || trimmed.includes("\\")) return "/admin";
  if (!/^\/admin(?:[/?#]|$)/.test(trimmed)) return "/admin";
  if (/^\/admin\/(?:login|setup-2fa)(?:[/?#]|$)/.test(trimmed)) return "/admin";
  return trimmed;
};

/**
 * True only for platform staff who are not attached to a business. Mirrors
 * the server admin capability gate: a staff-role account with any tenant
 * membership stays in the trader app and cannot enter the admin portal.
 */
export const isStaffSession = (
  session: Pick<IUser, "role" | "tenantId"> | null | undefined,
): boolean =>
  Boolean(session && isStaffRole(session.role) && !session.tenantId);

/**
 * Where a signed-in staff account belongs. Trader guards use this so staff
 * never enter onboarding or the trader dashboard.
 */
export const staffEntryPath = (
  session: IUser | null | undefined,
): string | null => {
  if (!isStaffSession(session)) return null;
  return session?.twoFactorEnabled === true ? "/admin" : "/admin/setup-2fa";
};

export type AdminGateMode = "shell" | "login" | "setup";

/**
 * Pure guard decision for the admin branch. Returns a redirect target or null
 * when the route may render.
 */
export const adminGateRedirect = ({
  mode,
  session,
  pathname,
  search = "",
}: {
  mode: AdminGateMode;
  session: IUser | null | undefined;
  pathname: string;
  search?: string;
}): string | null => {
  const staff = isStaffSession(session);
  const twoFactorOn = session?.twoFactorEnabled === true;
  const requested = new URLSearchParams(search).get("redirectTo");

  if (mode === "shell") {
    if (!session) {
      return `/admin/login?redirectTo=${encodeURIComponent(`${pathname}${search}`)}`;
    }
    if (!staff) return "/dashboard";
    if (!twoFactorOn) return "/admin/setup-2fa";
    return null;
  }

  if (!session) {
    return mode === "setup"
      ? `/admin/login?redirectTo=${encodeURIComponent(pathname)}`
      : null;
  }

  if (!staff) {
    // A trader who reached the admin login may sign in with another account;
    // on the setup screen they belong back in the trader app.
    return mode === "setup" ? "/dashboard" : null;
  }

  if (twoFactorOn) return safeAdminRedirect(requested);
  return mode === "login" ? "/admin/setup-2fa" : null;
};

const parsePage = (value: string | null): number => {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1;
};

const parseLimit = (value: string | null): AdminPageSize => {
  if (!value || !/^\d+$/.test(value)) return DEFAULT_ADMIN_LIMIT;
  const limit = Number(value);
  return (ADMIN_PAGE_SIZES as readonly number[]).includes(limit)
    ? (limit as AdminPageSize)
    : DEFAULT_ADMIN_LIMIT;
};

const parseEnum = <T extends string>(
  value: string | null | undefined,
  allowed: readonly T[],
): T | undefined => {
  if (!value) return undefined;
  return (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
};

const parseTrimmed = (
  value: string | null | undefined,
  maxLength: number,
): string | undefined => {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.length > maxLength) return undefined;
  return trimmed;
};

const appendQuery = (path: string, params: URLSearchParams): string => {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
};

export type AdminBusinessFilters = {
  search?: string;
  status?: BusinessStanding;
  subscriptionStatus?: AdminSubscriptionStatus;
  page: number;
  limit: AdminPageSize;
};

export const parseBusinessFilters = (
  searchParams: URLSearchParams,
): AdminBusinessFilters => ({
  ...(parseTrimmed(searchParams.get("search"), 100) && {
    search: parseTrimmed(searchParams.get("search"), 100),
  }),
  ...(parseEnum(searchParams.get("status"), BUSINESS_STANDINGS) && {
    status: parseEnum(searchParams.get("status"), BUSINESS_STANDINGS),
  }),
  ...(parseEnum(
    searchParams.get("subscriptionStatus"),
    ADMIN_SUBSCRIPTION_STATUSES,
  ) && {
    subscriptionStatus: parseEnum(
      searchParams.get("subscriptionStatus"),
      ADMIN_SUBSCRIPTION_STATUSES,
    ),
  }),
  page: parsePage(searchParams.get("page")),
  limit: parseLimit(searchParams.get("limit")),
});

export const buildBusinessesApiPath = (
  filters: AdminBusinessFilters,
): string => {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.status) params.set("status", filters.status);
  if (filters.subscriptionStatus) {
    params.set("subscriptionStatus", filters.subscriptionStatus);
  }
  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));
  return appendQuery("/admin/businesses", params);
};

export type AdminStaffFilters = {
  search?: string;
  role?: StaffRole;
  status?: StaffStatus;
  page: number;
  limit: AdminPageSize;
};

export const parseStaffFilters = (
  searchParams: URLSearchParams,
): AdminStaffFilters => {
  const search = parseTrimmed(searchParams.get("search"), 100);
  const role = parseEnum(searchParams.get("role"), STAFF_ROLES);
  const status = parseEnum(searchParams.get("status"), STAFF_STATUSES);
  return {
    ...(search && { search }),
    ...(role && { role }),
    ...(status && { status }),
    page: parsePage(searchParams.get("page")),
    limit: parseLimit(searchParams.get("limit")),
  };
};

export const buildStaffApiPath = (filters: AdminStaffFilters): string => {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.role) params.set("role", filters.role);
  if (filters.status) params.set("status", filters.status);
  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));
  return appendQuery("/admin/staff", params);
};

export type AdminAuditFilters = {
  tenantId?: string;
  group?: AuditGroupId;
  from?: string;
  to?: string;
  page: number;
  limit: AdminPageSize;
};

const parseDateInput = (value: string | null): string | undefined => {
  if (!value || !DATE_INPUT_RE.test(value)) return undefined;
  return value;
};

const parseTenantId = (value: string | null | undefined): string | undefined => {
  const trimmed = value?.trim();
  if (!trimmed || !TENANT_ID_RE.test(trimmed)) return undefined;
  return trimmed;
};

export const parseAuditFilters = (
  searchParams: URLSearchParams,
): AdminAuditFilters => ({
  ...(parseTenantId(searchParams.get("tenantId")) && {
    tenantId: parseTenantId(searchParams.get("tenantId")),
  }),
  ...(parseEnum(searchParams.get("group"), AUDIT_GROUPS) && {
    group: parseEnum(searchParams.get("group"), AUDIT_GROUPS),
  }),
  ...(parseDateInput(searchParams.get("from")) && {
    from: parseDateInput(searchParams.get("from")),
  }),
  ...(parseDateInput(searchParams.get("to")) && {
    to: parseDateInput(searchParams.get("to")),
  }),
  page: parsePage(searchParams.get("page")),
  limit: parseLimit(searchParams.get("limit")),
});

export const buildAuditApiPath = (filters: AdminAuditFilters): string => {
  const params = new URLSearchParams();
  if (filters.tenantId) params.set("tenantId", filters.tenantId);
  if (filters.group) params.set("group", filters.group);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", `${filters.to}T23:59:59`);
  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));
  return appendQuery("/admin/audit", params);
};

export type AdminWebhookFilters = {
  outcome?: WebhookOutcome;
  eventType?: string;
  tenantId?: string;
  reference?: string;
  from?: string;
  to?: string;
  page: number;
  limit: AdminPageSize;
};

export const parseWebhookFilters = (
  searchParams: URLSearchParams,
): AdminWebhookFilters => {
  const eventType = parseTrimmed(searchParams.get("eventType"), 80);
  const reference = parseTrimmed(searchParams.get("reference"), 100);
  const tenantId = parseTenantId(searchParams.get("tenantId"));
  const outcome = parseEnum(searchParams.get("outcome"), WEBHOOK_OUTCOMES);
  const from = parseDateInput(searchParams.get("from"));
  const to = parseDateInput(searchParams.get("to"));

  return {
    ...(outcome && { outcome }),
    ...(eventType && { eventType }),
    ...(tenantId && { tenantId }),
    ...(reference && { reference }),
    ...(from && { from }),
    ...(to && { to }),
    page: parsePage(searchParams.get("page")),
    limit: parseLimit(searchParams.get("limit")),
  };
};

export const buildWebhookEventsApiPath = (
  filters: AdminWebhookFilters,
): string => {
  const params = new URLSearchParams();
  if (filters.outcome) params.set("outcome", filters.outcome);
  if (filters.eventType) params.set("eventType", filters.eventType);
  if (filters.tenantId) params.set("tenantId", filters.tenantId);
  if (filters.reference) params.set("reference", filters.reference);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", `${filters.to}T23:59:59`);
  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));
  return appendQuery("/admin/webhook-events", params);
};

export type AdminVerificationFilterState = AdminVerificationFilters;

/** Defaults to the manual-review queue when the URL has no valid status. */
export const parseVerificationFilters = (
  searchParams: URLSearchParams,
): AdminVerificationFilters => ({
  status:
    parseEnum(searchParams.get("status"), ADMIN_VERIFICATION_STATUS_FILTERS) ??
    "manual_review",
  page: parsePage(searchParams.get("page")),
  limit: parseLimit(searchParams.get("limit")),
});

export const buildVerificationsApiPath = (
  filters: AdminVerificationFilters,
): string => {
  const params = new URLSearchParams();
  params.set("status", filters.status);
  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));
  return appendQuery("/admin/verifications", params);
};

export const adminVerificationReviewPath = (
  submissionId: string,
  action: AdminVerificationReviewAction,
): string =>
  `/admin/verifications/${encodeURIComponent(submissionId)}/${action}`;

/**
 * Identity verification review is available to both platform staff roles
 * (`admin` and `super_admin`); only super admins manage business controls.
 */
export const canReviewVerifications = (
  session: Pick<IUser, "role" | "tenantId"> | null | undefined,
): boolean => isStaffSession(session);

export const TENANT_ID_PATTERN = TENANT_ID_RE;

export const totpSecretFromUri = (uri: string): string => {
  try {
    return (
      new URL(uri.replace(/^otpauth:/, "http:")).searchParams.get("secret") ??
      uri
    );
  } catch {
    return uri;
  }
};

export const formatDurationMs = (ms: number | null): string => {
  if (ms === null) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
};

export const getErrorMessage = (
  error: unknown,
  fallback = "Something went wrong.",
): string =>
  error instanceof Error && error.message ? error.message : fallback;

export const isAdmin2faCode = (details: unknown): boolean =>
  typeof details === "object" &&
  details !== null &&
  (details as { code?: unknown }).code === "ADMIN_2FA_REQUIRED";
