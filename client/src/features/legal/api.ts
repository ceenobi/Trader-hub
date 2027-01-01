import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { BetaAgreementResponse, BetaAgreementStatus } from "@/types";

/** Public, no-store status/document for the versioned beta agreement gate. */
export const getBetaAgreementQuery = () =>
  queryOptions({
    queryKey: ["legal", "beta-agreement"],
    queryFn: async (): Promise<BetaAgreementStatus> => {
      const response = await api.get<BetaAgreementResponse["body"]>(
        "/legal/beta-agreement",
      );
      return response.body;
    },
    staleTime: 0,
    gcTime: 60 * 1000,
    retry: false,
    refetchOnMount: "always",
  });

export const useBetaAgreement = () => {
  const query = useQuery(getBetaAgreementQuery());
  // A cached "disabled" response must never unlock Google or hide the
  // checkbox while the fresh request is still in flight, and a failed refetch
  // must fail closed rather than trust cached status.
  const status =
    query.isError ||
    (query.isFetching && query.data?.enabled === false)
      ? undefined
      : query.data;
  return { ...query, data: status };
};
