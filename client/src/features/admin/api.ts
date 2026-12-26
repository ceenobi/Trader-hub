import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import {
  ADMIN_SUPER_ADMIN_REQUIRED_CODE,
  adminBusinessControlPath,
} from "@/lib/admin-controls";
import {
  buildAuditApiPath,
  buildBusinessesApiPath,
  buildWebhookEventsApiPath,
  type AdminAuditFilters,
  type AdminBusinessFilters,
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
  AdminOperationsBody,
  AdminOverviewBody,
  AdminWebhookEventsBody,
} from "@/types";

export const adminQueryKeys = {
  all: ["admin"] as const,
  overview: ["admin", "overview"] as const,
  operations: ["admin", "operations"] as const,
  businesses: (filters: AdminBusinessFilters) =>
    ["admin", "businesses", filters] as const,
  business: (tenantId: string) => ["admin", "business", tenantId] as const,
  audit: (filters: AdminAuditFilters) => ["admin", "audit", filters] as const,
  webhooks: (filters: AdminWebhookFilters) =>
    ["admin", "webhook-events", filters] as const,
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

export const getAdminOperationsQuery = () =>
  queryOptions({
    queryKey: adminQueryKeys.operations,
    queryFn: async (): Promise<AdminOperationsBody> =>
      (await api.get<AdminOperationsBody>("/admin/operations")).body,
  });

export const useAdminOperations = () => useQuery(getAdminOperationsQuery());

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
 * super_admin) gets this 403 from the four business-control mutations.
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
