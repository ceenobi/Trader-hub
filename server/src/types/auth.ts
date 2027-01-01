import type { TenantMembershipStatus, TenantRole } from "./tenant.js";

export const USER_ROLES = ["user", "admin", "super_admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Platform staff roles. Accounts in these roles must have no tenant membership. */
export const STAFF_ROLES = ["admin", "super_admin"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const isStaffRole = (role: unknown): role is StaffRole =>
  role === "admin" || role === "super_admin";

export type AuthFormDataType = {
  email: string;
  password: string;
  name: string;
  phone: string;
  /** Present only when the client accepted an active beta agreement. */
  betaAgreementVersion?: string;
};

export type LoginFormDataType = {
  identifier: string;
  password: string;
  /** Marks the admin-portal login so only eligible staff can start a session. */
  portal?: "admin";
};

export interface UserProfile {
  _id: string;
  email: string;
  emailVerified: boolean;
  role: UserRole;
  tenantId: string;
  tenantRole: TenantRole;
  membershipStatus: TenantMembershipStatus;
  isSuspended?: boolean;
  lastLoginAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ApiSuccessResponse<Tbody = undefined> = {
  success: true;
  message: string;
} & (Tbody extends undefined ? {} : { body: Tbody });

export type ApiErrorResponse<TDetails = undefined> = {
  success: false;
  message: string;
} & (TDetails extends undefined ? {} : { details: TDetails });

export type AuthResponse = ApiSuccessResponse<{
  twoFactorRequired?: boolean;
  twoFactorMethods?: string[];
  user?: {
    email: string;
    emailVerified: boolean;
    isOnboarded: boolean;
    tenantId?: string;
    tenantRole?: TenantRole;
    membershipStatus?: TenantMembershipStatus;
  };
}>;

export type ForgotPasswordResponse = ApiSuccessResponse<{
  message: string;
}>;

export type ResetPasswordResponse = ApiSuccessResponse<{
  message: string;
}>;

export type VerifyEmailResponse = ApiSuccessResponse<{
  message: string;
}>;

export type ResendOtpResponse = ApiSuccessResponse<{
  message: string;
}>;

export type LogoutResponse = ApiSuccessResponse<{
  message: string;
}>;
