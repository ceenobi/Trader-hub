import { IUser } from "../models/user.model.js";
import type { TenantMembershipStatus, TenantRole } from "./tenant.js";

export const USER_ROLES = ["user", "admin", "super_admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];


export type AuthFormDataType = {
  email: string;
  password: string;
  name: string;
  phone: string;
};

export type LoginFormDataType = {
  identifier: string;
  password: string;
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
  user: {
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

export type GetUserResponse = ApiSuccessResponse<IUser>;

export type ListUsersResponse = ApiSuccessResponse<IUser[]>;
