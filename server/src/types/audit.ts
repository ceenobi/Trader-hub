/**
 * Audit vocabulary. Kept beside the other `types` constants so validations,
 * the model and the recorder can share one list without importing the Mongoose
 * model into a schema file.
 */

export const AUDIT_ACTIONS = [
  // Authentication
  "signup",
  "signin",
  "signin_failed",
  "signout",
  "password_reset_requested",
  "password_reset",
  "email_verified",
  "two_factor_enabled",
  "two_factor_disabled",
  "session_revoked",
  // Team access
  "member_invited",
  "invite_accepted",
  "member_role_changed",
  "member_removed",
  "account_deleted",
  // Catalogue
  "product_created",
  "product_updated",
  "product_archived",
  "product_restored",
  "product_price_changed",
  "product_cost_changed",
  "customer_created",
  "customer_updated",
  "customer_deleted",
  "supplier_created",
  "supplier_updated",
  "supplier_deactivated",
  "purchase_order_created",
  "purchase_order_updated",
  "purchase_order_ordered",
  "purchase_order_received",
  "purchase_order_cancelled",
  "purchase_order_returned",
  // Money
  "invoice_issued",
  "invoice_voided",
  "payment_recorded",
  "payment_reversed",
  "refund_recorded",
  // AI assistance
  "ai_order_capture",
  // Settings
  "store_created",
  "store_archived",
  "store_restored",
  "store_settings_changed",
  "payout_account_changed",
  "business_profile_changed",
  "ai_settings_changed",
  "verification_submitted",
  "verification_approved",
  "verification_rejected",
  "verification_warning_sent",
  // Platform (Ownashop staff)
  "admin_users_listed",
  "admin_tenant_audit_viewed",
  "admin_overview_viewed",
  "admin_businesses_listed",
  "admin_business_viewed",
  "admin_platform_audit_viewed",
  "admin_operations_viewed",
  "admin_webhook_events_viewed",
  "admin_verifications_listed",
  "admin_verification_approved",
  "admin_verification_rejected",
  "admin_granted",
  "admin_staff_listed",
  "staff_created",
  "staff_promoted",
  "staff_demoted",
  "staff_suspended",
  "staff_restored",
  "staff_sessions_revoked",
  "staff_two_factor_reset",
  "business_suspended",
  "business_restored",
  "business_payments_paused",
  "business_payments_resumed",
  "webhook_event_retried",
  "email_queue_retried",
  "subscription_repaired",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_GROUP_IDS = [
  "auth",
  "access",
  "catalogue",
  "money",
  "settings",
  "platform",
] as const;

export type AuditGroup = (typeof AUDIT_GROUP_IDS)[number];

/**
 * Groups the UI filters by, so a trader picks "Team access" rather than
 * knowing individual action names. Every action belongs to exactly one group;
 * `audit.test.ts` enforces that.
 */
export const AUDIT_GROUPS: Record<AuditGroup, readonly AuditAction[]> = {
  auth: [
    "signup",
    "signin",
    "signin_failed",
    "signout",
    "password_reset_requested",
    "password_reset",
    "email_verified",
    "two_factor_enabled",
    "two_factor_disabled",
    "session_revoked",
  ],
  access: [
    "member_invited",
    "invite_accepted",
    "member_role_changed",
    "member_removed",
    "account_deleted",
  ],
  catalogue: [
    "product_created",
    "product_updated",
    "product_archived",
    "product_restored",
    "product_price_changed",
    "product_cost_changed",
    "customer_created",
    "customer_updated",
    "customer_deleted",
    "supplier_created",
    "supplier_updated",
    "supplier_deactivated",
    "purchase_order_created",
    "purchase_order_updated",
    "purchase_order_ordered",
    "purchase_order_received",
    "purchase_order_cancelled",
    "purchase_order_returned",
  ],
  money: [
    "invoice_issued",
    "invoice_voided",
    "payment_recorded",
    "payment_reversed",
    "refund_recorded",
    "ai_order_capture",
  ],
  settings: [
    "store_created",
    "store_archived",
    "store_restored",
    "store_settings_changed",
    "payout_account_changed",
    "business_profile_changed",
    "ai_settings_changed",
    "verification_submitted",
    "verification_approved",
    "verification_rejected",
    "verification_warning_sent",
  ],
  platform: [
    "admin_users_listed",
    "admin_tenant_audit_viewed",
    "admin_overview_viewed",
    "admin_businesses_listed",
    "admin_business_viewed",
    "admin_platform_audit_viewed",
    "admin_operations_viewed",
    "admin_webhook_events_viewed",
    "admin_verifications_listed",
    "admin_verification_approved",
    "admin_verification_rejected",
    "admin_granted",
    "admin_staff_listed",
    "staff_created",
    "staff_promoted",
    "staff_demoted",
    "staff_suspended",
    "staff_restored",
    "staff_sessions_revoked",
    "staff_two_factor_reset",
    "business_suspended",
    "business_restored",
    "business_payments_paused",
    "business_payments_resumed",
    "webhook_event_retried",
    "email_queue_retried",
    "subscription_repaired",
  ],
} satisfies Record<AuditGroup, readonly AuditAction[]>;

export const AUDIT_ACTOR_ROLES = [
  "owner",
  "manager",
  "staff",
  "admin",
  "super_admin",
  "system",
  // An unauthenticated attempt: a failed sign-in has no verified identity, and
  // calling that "system" would misrepresent it.
  "anonymous",
] as const;

export type AuditActorRole = (typeof AUDIT_ACTOR_ROLES)[number];

/** Metadata is a flat bag of primitives - never a document or request body. */
export type AuditMetadata = Record<string, string | number | boolean | null>;

/** Twelve months, then Mongo drops the row. Fixed by policy, not configurable. */
export const AUDIT_RETENTION_SECONDS = 365 * 24 * 60 * 60;
