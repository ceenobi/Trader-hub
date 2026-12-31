import { queryOptions, useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  TenantSummaryResponse,
  TenantVerificationResponse,
  TenantVerificationState,
  VerificationSubmitRequest,
} from "@/types";

export const getTenantSummaryQuery = () =>
  queryOptions({
    queryKey: ["tenant-summary"],
    queryFn: () => api.get<TenantSummaryResponse["body"]>("/tenant"),
  });

export const tenantVerificationQueryKey = ["tenant-verification"] as const;

export const getTenantVerificationQuery = () =>
  queryOptions({
    queryKey: tenantVerificationQueryKey,
    queryFn: async (): Promise<TenantVerificationState> =>
      (await api.get<TenantVerificationState>("/tenant/verification")).body,
  });

/**
 * Submit a BVN/NIN for Tier 1 verification. The raw number only lives in
 * the request body; nothing is stored in mutation state beyond the call.
 */
export const useSubmitVerification = () =>
  useMutation({
    mutationFn: (body: VerificationSubmitRequest) =>
      api.post<TenantVerificationState>("/tenant/verification", body),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: tenantVerificationQueryKey }),
        queryClient.invalidateQueries({ queryKey: ["tenant-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
    },
  });

export type { TenantVerificationResponse };
