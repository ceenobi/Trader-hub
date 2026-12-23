import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { DataQualityResponse } from "@/types";

/** Possible duplicates; read-only, so a short stale window is fine. */
export const getDataQualityQuery = () =>
  queryOptions({
    queryKey: ["data-quality"],
    queryFn: () => api.get<DataQualityResponse["body"]>("/tenant/data-quality"),
    staleTime: 60 * 1000,
  });
