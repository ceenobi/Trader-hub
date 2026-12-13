import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  PaymentDetailResponse,
  PaymentListResponse,
  PaymentProvider,
  PaymentRange,
  PaymentRangeSummaryResponse,
  PaymentStatus,
} from "@/types";

export type PaymentListParams = {
  search?: string;
  status?: PaymentStatus;
  provider?: PaymentProvider;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
};

const buildPaymentsPath = (params: PaymentListParams = {}): string => {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.status) query.set("status", params.status);
  if (params.provider) query.set("provider", params.provider);
  if (params.from) query.set("from", params.from);
  if (params.to) query.set("to", params.to);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const search = query.toString();
  return search ? `/payments?${search}` : "/payments";
};

export const getPaymentsQuery = (params: PaymentListParams = {}) =>
  queryOptions({
    queryKey: ["payments", params],
    queryFn: () =>
      api.get<PaymentListResponse["body"]>(buildPaymentsPath(params)),
  });

export const usePayments = (params: PaymentListParams = {}) =>
  useQuery(getPaymentsQuery(params));

export const getPaymentRangeSummaryQuery = (range: PaymentRange) =>
  queryOptions({
    queryKey: ["payments", "summary", range],
    queryFn: () =>
      api.get<PaymentRangeSummaryResponse["body"]>(
        `/payments/summary?range=${range}`,
      ),
  });

export const usePaymentRangeSummary = (range: PaymentRange) =>
  useQuery(getPaymentRangeSummaryQuery(range));

export const getPaymentQuery = (paymentId: string) =>
  queryOptions({
    queryKey: ["payments", paymentId],
    queryFn: () =>
      api.get<PaymentDetailResponse["body"]>(
        `/payments/${encodeURIComponent(paymentId)}`,
      ),
    enabled: Boolean(paymentId),
  });

export const usePayment = (paymentId: string) =>
  useQuery(getPaymentQuery(paymentId));

export const downloadPaymentReceipt = async (
  paymentId: string,
): Promise<Blob> =>
  api.download(`/payments/${encodeURIComponent(paymentId)}/receipt.pdf`);
