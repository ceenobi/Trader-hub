import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { PaymentRange, ProfitReportResponse } from "@/types";

export const getProfitReportQuery = (range: PaymentRange) =>
  queryOptions({
    queryKey: ["reports", "profit", range],
    queryFn: () =>
      api.get<ProfitReportResponse["body"]>(
        `/reports/profit?range=${encodeURIComponent(range)}`,
      ),
    staleTime: 60 * 1000,
  });

export const useProfitReport = (range: PaymentRange) =>
  useQuery(getProfitReportQuery(range));
