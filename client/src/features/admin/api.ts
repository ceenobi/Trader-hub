import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import {
  ADMIN_SUPER_ADMIN_REQUIRED_CODE,
  adminBusinessControlPath,
} from "@/lib/admin-controls";
import { adminVerificationReviewPath } from "@/lib/admin";
import { adminStaffMutationPath } from "@/lib/admin-staff";
import {
  adminSupportActionPath,
  type AdminSupportTarget,
} from "@/lib/admin-support";
import {
  buildAuditApiPath,
  buildBusinessesApiPath,
  buildStaffApiPath,
  buildVerificationsApiPath,
  buildWebhookEventsApiPath,
  type AdminAuditFilters,
  type AdminBusinessFilters,
  type AdminStaffFilters,
  type AdminWebhookFilters,
} from "@/lib/admin";
import type {
  AdminAuditBody,
  AdminBusinessControlAction,
  AdminBusinessControlBody,
  AdminBusinessControlRequest,
  AdminBusinessControlResponse,
  AdminBusinessDetailBody,
  AdminBusinessesBody,
  AdminCreateStaffBody,
  AdminCreateStaffRequest,
  AdminCreateStaffResponse,
  AdminOperationsBody,
  AdminOverviewBody,
  AdminStaffListBody,
  AdminStaffMutationAction,
  AdminStaffMutationBody,
  AdminStaffMutationRequest,
  AdminStaffMutationResponse,
  AdminSupportBody,
  AdminSupportRequest,
  AdminSupportResponse,
  AdminVerificationFilters,
  AdminVerificationItem,
  AdminVerificationReviewAction,
  AdminVerificationReviewBody,
  AdminVerificationReviewRequest,
  AdminVerificationReviewResponse,
  AdminVerificationsBody,
  AdminWebhookEventsBody,
} from "@/types";

export const adminQueryKeys = {
  all: ["admin"] as const,
  overview: ["admin", "overview"] as const,
  operations: ["admin", "operations"] as const,
  businesses: (filters: AdminBusinessFilters) =>
    ["admin", "businesses", filters] as const,
  business: (tenantId: string) => ["admin", "business", tenantId] as const,
  staff: (filters: AdminStaffFilters) =>
    ["admin", "staff", filters] as const,
  audit: (filters: AdminAuditFilters) => ["admin", "audit", filters] as const,
  webhooks: (filters: AdminWebhookFilters) =>
    ["admin", "webhook-events", filters] as const,
  verifications: (filters: AdminVerificationFilters) =>
    ["admin", "verifications", filters] as const,
};

export const getAdminOverviewQuery = () =>
  queryOptions({
    queryKey: adminQueryKeys.overview,
    queryFn: async (): Promise<AdminOverviewBody> =>
      (await api.get<AdminOverviewBody>("/admin/overview")).body,
  });

export const useAdminOverview = () => useQuery(getAdminOverviewQuery());

export const getAdminBusinessesQuery = (filters: AdminBusinessFilters) =>
  queryOptions({
    queryKey: adminQueryKeys.businesses(filters),
    queryFn: async (): Promise<AdminBusinessesBody> =>
      (await api.get<AdminBusinessesBody>(buildBusinessesApiPath(filters))).body,
  });

export const useAdminBusinesses = (filters: AdminBusinessFilters) =>
  useQuery(getAdminBusinessesQuery(filters));

export const getAdminBusinessDetailQuery = (tenantId: string) =>
  queryOptions({
    queryKey: adminQueryKeys.business(tenantId),
    queryFn: async (): Promise<AdminBusinessDetailBody> =>
      (
        await api.get<AdminBusinessDetailBody>(
          `/admin/businesses/${encodeURIComponent(tenantId)}`,
        )
      ).body,
  });

export const useAdminBusinessDetail = (tenantId: string) =>
  useQuery({
    ...getAdminBusinessDetailQuery(tenantId),
    enabled: Boolean(tenantId),
  });

export const getAdminAuditQuery = (filters: AdminAuditFilters) =>
  queryOptions({
    queryKey: adminQueryKeys.audit(filters),
    queryFn: async (): Promise<AdminAuditBody> =>
      (await api.get<AdminAuditBody>(buildAuditApiPath(filters))).body,
  });

export const useAdminAudit = (
  filters: AdminAuditFilters,
  enabled = true,
) => useQuery({ ...getAdminAuditQuery(filters), enabled });

export const getAdminStaffQuery = (filters: AdminStaffFilters) =>
  queryOptions({
    queryKey: adminQueryKeys.staff(filters),
    queryFn: async (): Promise<AdminStaffListBody> =>
      (await api.get<AdminStaffListBody>(buildStaffApiPath(filters))).body,
  });

export const useAdminStaff = (filters: AdminStaffFilters) =>
  useQuery(getAdminStaffQuery(filters));

export const getAdminOperationsQuery = () =>
  queryOptions({
    queryKey: adminQueryKeys.operations,
    queryFn: async (): Promise<AdminOperationsBody> =>
      (await api.get<AdminOperationsBody>("/admin/operations")).body,
  });

export const useAdminOperations = () => useQuery(getAdminOperationsQuery());

export const getAdminVerificationsQuery = (
  filters: AdminVerificationFilters,
) =>
  queryOptions({
    queryKey: adminQueryKeys.verifications(filters),
    queryFn: async (): Promise<AdminVerificationsBody> =>
      (await api.get<AdminVerificationsBody>(buildVerificationsApiPath(filters)))
        .body,
  });

export const useAdminVerifications = (filters: AdminVerificationFilters) =>
  useQuery(getAdminVerificationsQuery(filters));

export type AdminVerificationReviewInput = {
  submissionId: string;
  tenantId?: string;
  action: AdminVerificationReviewAction;
  body: AdminVerificationReviewRequest;
};

/**
 * Approve or reject a manual-review verification. Both staff roles may
 * decide; on success refresh the queue, any visible business detail, the
 * overview, and the audit trail.
 */
export const useAdminVerificationReview = () =>
  useMutation({
    mutationFn: async ({
      submissionId,
      action,
      body,
    }: AdminVerificationReviewInput): Promise<AdminVerificationReviewResponse> =>
      api.post<AdminVerificationReviewBody>(
        adminVerificationReviewPath(submissionId, action),
        body,
      ),
    onSuccess: async (_response, { tenantId }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["admin", "verifications"],
        }),
        queryClient.invalidateQueries({ queryKey: ["admin", "business"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "audit"] }),
        queryClient.invalidateQueries({ queryKey: adminQueryKeys.overview }),
        ...(tenantId
          ? [
              queryClient.invalidateQueries({
                queryKey: adminQueryKeys.business(tenantId),
                exact: true,
              }),
            ]
          : []),
      ]);
    },
  });

export type { AdminVerificationItem };

export const getAdminWebhookEventsQuery = (filters: AdminWebhookFilters) =>
  queryOptions({
    queryKey: adminQueryKeys.webhooks(filters),
    queryFn: async (): Promise<AdminWebhookEventsBody> =>
      (
        await api.get<AdminWebhookEventsBody>(
          buildWebhookEventsApiPath(filters),
        )
      ).body,
  });

export const useAdminWebhookEvents = (
  filters: AdminWebhookFilters,
  enabled = true,
) => useQuery({ ...getAdminWebhookEventsQuery(filters), enabled });

export const isAdmin2faRequiredError = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status === 403 &&
  typeof error.details === "object" &&
  error.details !== null &&
  (error.details as { code?: unknown }).code === "ADMIN_2FA_REQUIRED";

/**
 * A staff account whose role was reduced (or whose fresh session is no longer
 * super_admin) gets this 403 from the business-control and support-action
 * mutations.
 */
export const isAdminSuperAdminRequiredError = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status === 403 &&
  typeof error.details === "object" &&
  error.details !== null &&
  (error.details as { code?: unknown }).code ===
    ADMIN_SUPER_ADMIN_REQUIRED_CODE;

export type AdminAuthFailureTarget = "setup-2fa" | "login";

/**
 * Where an admin read/mutation rejection should send the browser. Shared by
 * the query guard and mutation error handling so the destinations match.
 */
export const adminAuthFailureTarget = (
  error: unknown,
): AdminAuthFailureTarget | null => {
  if (!(error instanceof ApiError)) return null;
  if (isAdmin2faRequiredError(error)) return "setup-2fa";
  if (error.status === 401 || error.status === 403) return "login";
  return null;
};

export type AdminBusinessControlInput = {
  action: AdminBusinessControlAction;
  tenantId: string;
  body: AdminBusinessControlRequest;
};

/**
 * Super-admin-only business controls. On success refresh only the detail,
 * business lists, overview, and audit trail; sessions, operations, and
 * webhooks are left alone.
 */
export const useAdminBusinessControl = () =>
  useMutation({
    mutationFn: async ({
      action,
      tenantId,
      body,
    }: AdminBusinessControlInput): Promise<AdminBusinessControlResponse> =>
      api.post<AdminBusinessControlBody>(
        adminBusinessControlPath(action, tenantId),
        body,
      ),
    onSuccess: async (_response, { tenantId }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: adminQueryKeys.business(tenantId),
          exact: true,
        }),
        queryClient.invalidateQueries({ queryKey: ["admin", "businesses"] }),
        queryClient.invalidateQueries({ queryKey: adminQueryKeys.overview }),
        queryClient.invalidateQueries({ queryKey: ["admin", "audit"] }),
      ]);
    },
  });

export type AdminStaffControlInput = {
  action: AdminStaffMutationAction;
  userId: string;
  body: AdminStaffMutationRequest;
};

/**
 * Creates a platform staff account. The response carries the generated
 * one-time password, so the mutation cache is disabled (`gcTime: 0`) and the
 * caller must display it once without persisting it.
 */
export const useAdminCreateStaff = () =>
  useMutation({
    gcTime: 0,
    mutationFn: async (
      body: AdminCreateStaffRequest,
    ): Promise<AdminCreateStaffResponse> =>
      api.post<AdminCreateStaffBody>("/admin/staff", body),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "staff"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "audit"] }),
      ]);
    },
  });

/**
 * Super-admin-only staff management mutations. On success refresh only the
 * staff directory and the admin audit trail; other admin screens are left
 * alone.
 */
export const useAdminStaffControl = () =>
  useMutation({
    mutationFn: async ({
      action,
      userId,
      body,
    }: AdminStaffControlInput): Promise<AdminStaffMutationResponse> =>
      api.post<AdminStaffMutationBody>(
        adminStaffMutationPath(action, userId),
        body,
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "staff"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "audit"] }),
      ]);
    },
  });

export type AdminSupportActionInput = {
  target: AdminSupportTarget;
  body: AdminSupportRequest;
};

/**
 * Super-admin-only Phase 3 support actions. On success refresh only the
 * queries affected by that action; sessions are left alone.
 */
export const useAdminSupportAction = () =>
  useMutation({
    mutationFn: async ({
      target,
      body,
    }: AdminSupportActionInput): Promise<AdminSupportResponse> =>
      api.post<AdminSupportBody>(adminSupportActionPath(target), body),
    onSuccess: async (_response, variables) => {
      const { target } = variables;
      const invalidations = [
        queryClient.invalidateQueries({ queryKey: adminQueryKeys.overview }),
        queryClient.invalidateQueries({ queryKey: ["admin", "audit"] }),
      ];
      switch (target.action) {
        case "retry-webhook":
          invalidations.push(
            queryClient.invalidateQueries({
              queryKey: ["admin", "webhook-events"],
            }),
            queryClient.invalidateQueries({
              queryKey: adminQueryKeys.operations,
            }),
          );
          break;
        case "retry-email":
          invalidations.push(
            queryClient.invalidateQueries({
              queryKey: adminQueryKeys.operations,
            }),
          );
          break;
        case "reconcile-subscription":
        case "apply-subscription-payment":
          invalidations.push(
            queryClient.invalidateQueries({
              queryKey: adminQueryKeys.business(target.tenantId),
              exact: true,
            }),
            queryClient.invalidateQueries({ queryKey: ["admin", "businesses"] }),
          );
          break;
      }
      await Promise.all(invalidations);
    },
  });

/**
 * Turns the server's authoritative admin gate responses into the right
 * redirects: a missing/existing non-admin session goes back to the admin
 * login, and a stale 2FA state goes to the enrollment screen. Active data is
 * never shown for these responses because the query rejects.
 */
export const useAdminQueryGuard = (error: unknown): void => {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const target = adminAuthFailureTarget(error);
    if (!target) return;
    const current = `${location.pathname}${location.search}`;
    if (target === "setup-2fa") {
      void queryClient.invalidateQueries({ queryKey: ["session"] });
      navigate(
        `/admin/setup-2fa?redirectTo=${encodeURIComponent(current)}`,
        { replace: true },
      );
      return;
    }
    queryClient.removeQueries({ queryKey: ["session"] });
    navigate(`/admin/login?redirectTo=${encodeURIComponent(current)}`, {
      replace: true,
    });
  }, [error, location.pathname, location.search, navigate]);
};
