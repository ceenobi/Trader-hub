import { isStaffSession } from "@/lib/admin";
import type {
  AdminBusinessControlAction,
  AdminBusinessControlRequest,
  IUser,
} from "@/types";

export const ADMIN_SUPER_ADMIN_REQUIRED_CODE = "ADMIN_SUPER_ADMIN_REQUIRED";

export type AdminBusinessControlConfig = {
  action: AdminBusinessControlAction;
  confirmation: string;
  reasonRequired: boolean;
  dialogTitle: string;
  consequences: string;
  reasonHint: string;
  submitLabel: string;
  pendingLabel: string;
  fallbackError: string;
};

const CONTROL_SUFFIX: Record<AdminBusinessControlAction, string> = {
  suspend: "suspend",
  restore: "restore",
  pause: "payments/pause",
  resume: "payments/resume",
};

/** API path for a business control mutation, with the id encoded. */
export const adminBusinessControlPath = (
  action: AdminBusinessControlAction,
  tenantId: string,
): string =>
  `/admin/businesses/${encodeURIComponent(tenantId)}/${CONTROL_SUFFIX[action]}`;

export const ADMIN_BUSINESS_CONTROLS: Record<
  AdminBusinessControlAction,
  AdminBusinessControlConfig
> = {
  suspend: {
    action: "suspend",
    confirmation: "SUSPEND",
    reasonRequired: true,
    dialogTitle: "Suspend business?",
    consequences:
      "Blocks every member from signing in or using the app, revokes active sessions, and hides public invoice and statement pages. Records are kept. Online-payments pause state is not changed.",
    reasonHint:
      "Required. Do not include customer secrets or personal data.",
    submitLabel: "Suspend business",
    pendingLabel: "Suspending…",
    fallbackError: "Could not suspend this business.",
  },
  restore: {
    action: "restore",
    confirmation: "RESTORE",
    reasonRequired: false,
    dialogTitle: "Restore business?",
    consequences:
      "Lets members sign in and use the app again and re-enables public invoice and statement pages. Online-payments pause state is not changed.",
    reasonHint:
      "Optional. Do not include customer secrets or personal data.",
    submitLabel: "Restore business",
    pendingLabel: "Restoring…",
    fallbackError: "Could not restore this business.",
  },
  pause: {
    action: "pause",
    confirmation: "PAUSE",
    reasonRequired: true,
    dialogTitle: "Pause online payments?",
    consequences:
      "Stops new online checkout for this business's invoices. Bank transfer and public invoice and statement pages keep working, and the business can still sign in and trade. Suspension state is not changed.",
    reasonHint:
      "Required. Do not include customer secrets or personal data.",
    submitLabel: "Pause online payments",
    pendingLabel: "Pausing…",
    fallbackError: "Could not pause online payments.",
  },
  resume: {
    action: "resume",
    confirmation: "RESUME",
    reasonRequired: false,
    dialogTitle: "Resume online payments?",
    consequences:
      "Allows the business to accept online payments again where Paystack is configured. If the business is suspended, access remains blocked until restored. Bank transfer and suspension state are not changed.",
    reasonHint:
      "Optional. Do not include customer secrets or personal data.",
    submitLabel: "Resume online payments",
    pendingLabel: "Resuming…",
    fallbackError: "Could not resume online payments.",
  },
};

/**
 * Only super_admin platform staff may change a business's standing or
 * online-payments state. Tenant members are never staff, even if they hold a
 * staff role, and `admin` stays read-only.
 */
export const canManageBusinessControls = (
  session: Pick<IUser, "role" | "tenantId"> | null | undefined,
): boolean =>
  Boolean(
    session && session.role === "super_admin" && isStaffSession(session),
  );

export type AdminBusinessControlFormValues = {
  reason?: string;
  confirmation: string;
};

/**
 * Builds the mutation body: trims any supplied reason and omits a blank
 * optional reason so the server never receives `reason: ""`.
 */
export const buildAdminBusinessControlRequest = (
  action: AdminBusinessControlAction,
  values: AdminBusinessControlFormValues,
): AdminBusinessControlRequest => {
  const { reasonRequired } = ADMIN_BUSINESS_CONTROLS[action];
  const reason = (values.reason ?? "").trim();
  const omitOptionalReason = !reasonRequired && reason === "";
  return {
    confirmation: values.confirmation,
    ...(omitOptionalReason ? {} : { reason }),
  };
};
