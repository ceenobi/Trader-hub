import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { TenantSummaryResponse } from "@/types";

export const getTenantSummaryQuery = () =>
  queryOptions({
    queryKey: ["tenant-summary"],
    queryFn: () => api.get<TenantSummaryResponse["body"]>("/tenant"),
  });
