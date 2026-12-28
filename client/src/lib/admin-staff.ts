import { isStaffSession, type StaffRole } from "@/lib/admin";
import type {
  AdminStaffMutationAction,
  AdminStaffMutationRequest,
  IUser,
} from "@/types";

export type AdminStaffControlConfig = {
  action: AdminStaffMutationAction;
  confirmation: string;
  reasonRequired: boolean;
  destructive: boolean;
  dialogTitle: string;
  consequences: string;
  reasonHint: string;
  submitLabel: string;
  pendingLabel: string;
  fallbackError: string;
};

const CONTROL_SUFFIX: Record<AdminStaffMutationAction, string> = {
  promote: "promote",
  demote: "demote",
  suspend: "suspend",
  restore: "restore",
  "revoke-sessions": "revoke-sessions",
  "reset-2fa": "reset-2fa",
};

/** API path for a staff-management mutation, with the user id encoded. */
export const adminStaffMutationPath = (
  action: AdminStaffMutationAction,
  userId: string,
): string =>
  `/admin/staff/${encodeURIComponent(userId)}/${CONTROL_SUFFIX[action]}`;

export const ADMIN_STAFF_CONTROLS: Record<
  AdminStaffMutationAction,
  AdminStaffControlConfig
> = {
  promote: {
    action: "promote",
    confirmation: "PROMOTE",
    reasonRequired: false,
    destructive: false,
    dialogTitle: "Promote to super admin?",
    consequences:
      "Gives this staff member full super-admin controls, including business controls and staff management. Revokes their active sessions so they must sign in again.",
    reasonHint: "Optional. Do not include passwords or personal data.",
    submitLabel: "Promote staff member",
    pendingLabel: "Promoting…",
    fallbackError: "Could not promote this staff member.",
  },
  demote: {
    action: "demote",
    confirmation: "DEMOTE",
    reasonRequired: false,
    destructive: true,
    dialogTitle: "Move to admin?",
    consequences:
      "Reduces this staff member to read-only admin access. Revokes their active sessions so they must sign in again. The last active super admin cannot be demoted.",
    reasonHint: "Optional. Do not include passwords or personal data.",
    submitLabel: "Move to admin",
    pendingLabel: "Updating role…",
    fallbackError: "Could not change this staff member's role.",
  },
  suspend: {
    action: "suspend",
    confirmation: "SUSPEND",
    reasonRequired: true,
    destructive: true,
    dialogTitle: "Suspend staff account?",
    consequences:
      "Blocks this staff member from signing in or using the admin console and revokes active sessions. Credentials and two-factor enrollment are kept so access can be restored later. The last active super admin cannot be suspended.",
    reasonHint: "Required. Do not include passwords or personal data.",
    submitLabel: "Suspend staff account",
    pendingLabel: "Suspending…",
    fallbackError: "Could not suspend this staff account.",
  },
  restore: {
    action: "restore",
    confirmation: "RESTORE",
    reasonRequired: false,
    destructive: false,
    dialogTitle: "Restore staff access?",
    consequences:
      "Allows this staff member to sign in and use the admin console again. Their role and two-factor authentication state are unchanged.",
    reasonHint: "Optional. Do not include passwords or personal data.",
    submitLabel: "Restore staff access",
    pendingLabel: "Restoring…",
    fallbackError: "Could not restore this staff account.",
  },
  "revoke-sessions": {
    action: "revoke-sessions",
    confirmation: "REVOKE",
    reasonRequired: false,
    destructive: true,
    dialogTitle: "Revoke active sessions?",
    consequences:
      "Signs this staff member out of every device immediately. They can sign in again with their existing password and two-factor authentication.",
    reasonHint: "Optional. Do not include passwords or personal data.",
    submitLabel: "Revoke sessions",
    pendingLabel: "Revoking…",
    fallbackError: "Could not revoke this staff member's sessions.",
  },
  "reset-2fa": {
    action: "reset-2fa",
    confirmation: "RESET",
    reasonRequired: true,
    destructive: true,
    dialogTitle: "Reset two-factor authentication?",
    consequences:
      "Removes the authenticator enrollment and trusted-device records, turns off two-factor for this account, and revokes active sessions. The staff member must enroll two-factor authentication again before re-entering the admin console.",
    reasonHint: "Required. Do not include codes or secrets.",
    submitLabel: "Reset two-factor",
    pendingLabel: "Resetting…",
    fallbackError: "Could not reset two-factor authentication.",
  },
};

/**
 * Only super_admin platform staff may add or manage staff accounts. Tenant
 * members are never staff, even if they hold a staff role, and `admin` stays
 * read-only.
 */
export const canManageStaffControls = (
  session: Pick<IUser, "role" | "tenantId"> | null | undefined,
): boolean =>
  Boolean(
    session && session.role === "super_admin" && isStaffSession(session),
  );

export type StaffActionTarget = {
  id: string;
  role: StaffRole;
  isSuspended: boolean;
  twoFactorEnabled: boolean;
};

export type StaffActionAvailability = {
  visible: boolean;
  disabled: boolean;
  reason?: string;
};

/**
 * Client-side mirror of the server's self-action guards. The server remains
 * authoritative for the last-active-super-admin rule and for every mutation.
 */
export const staffActionAvailability = (
  action: AdminStaffMutationAction,
  staff: StaffActionTarget,
  actorId: string | null | undefined,
): StaffActionAvailability => {
  const isSelf = Boolean(actorId && actorId === staff.id);

  switch (action) {
    case "promote":
      return {
        visible: staff.role === "admin",
        disabled: isSelf,
        ...(isSelf && { reason: "You cannot change your own role." }),
      };
    case "demote":
      return {
        visible: staff.role === "super_admin",
        disabled: isSelf,
        ...(isSelf && { reason: "You cannot demote your own account." }),
      };
    case "suspend":
      return {
        visible: !staff.isSuspended,
        disabled: isSelf,
        ...(isSelf && { reason: "You cannot suspend your own account." }),
      };
    case "restore":
      return { visible: staff.isSuspended, disabled: false };
    case "revoke-sessions":
      return {
        visible: true,
        disabled: isSelf,
        ...(isSelf && {
          reason: "You cannot revoke your own sessions from staff management.",
        }),
      };
    case "reset-2fa":
      return {
        visible: true,
        disabled: isSelf || !staff.twoFactorEnabled,
        ...(isSelf
          ? { reason: "You cannot reset your own two-factor authentication." }
          : !staff.twoFactorEnabled && {
              reason:
                "Two-factor authentication is not enabled for this account.",
            }),
      };
  }
};

export type AdminStaffMutationFormValues = {
  reason?: string;
  confirmation: string;
};

/**
 * Builds the mutation body: trims any supplied reason and omits a blank
 * optional reason so the server never receives `reason: ""`.
 */
export const buildAdminStaffMutationRequest = (
  action: AdminStaffMutationAction,
  values: AdminStaffMutationFormValues,
): AdminStaffMutationRequest => {
  const { reasonRequired } = ADMIN_STAFF_CONTROLS[action];
  const reason = (values.reason ?? "").trim();
  const omitOptionalReason = !reasonRequired && reason === "";
  return {
    confirmation: values.confirmation,
    ...(omitOptionalReason ? {} : { reason }),
  };
};
