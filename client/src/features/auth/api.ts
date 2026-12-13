import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { AuthProvidersResponse } from "@/types";

/** Which social providers the API has credentials for. */
export const getAuthProvidersQuery = () =>
  queryOptions({
    queryKey: ["auth", "providers"],
    queryFn: () => api.get<AuthProvidersResponse["body"]>("/auth/providers"),
    staleTime: 5 * 60 * 1000,
  });

export const useAuthProviders = () => useQuery(getAuthProvidersQuery());
