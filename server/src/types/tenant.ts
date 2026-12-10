export const TENANT_ROLES = ["owner", "manager", "staff"] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

export const INVITABLE_TENANT_ROLES = ["manager", "staff"] as const;
export type InvitableTenantRole = (typeof INVITABLE_TENANT_ROLES)[number];

export const TENANT_MEMBERSHIP_STATUSES = ["active", "removed"] as const;
export type TenantMembershipStatus = (typeof TENANT_MEMBERSHIP_STATUSES)[number];

export const TENANT_INVITE_STATUSES = [
  "pending",
  "accepted",
  "revoked",
  "expired",
] as const;
export type TenantInviteStatus = (typeof TENANT_INVITE_STATUSES)[number];
