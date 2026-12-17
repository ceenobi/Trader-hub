import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  PaymentDetailResponse,
  PaymentListResponse,
  PaymentProvider,
  PaymentRange,
  PaymentRangeSummaryResponse,
  PaymentStatus,
  RecordRefundResponse,
} from "@/types";

export type PaymentListParams = {
  search?: string;
  status?: PaymentStatus;
  provider?: PaymentProvider;
  storeId?: string;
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
  if (params.storeId) query.set("storeId", params.storeId);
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

export const usePayments = (
  params: PaymentListParams = {},
  options: { enabled?: boolean } = {},
) => useQuery({ ...getPaymentsQuery(params), enabled: options.enabled });

export const getPaymentRangeSummaryQuery = (range: PaymentRange) =>
  queryOptions({
    queryKey: ["payments", "summary", range],
    // Keep the previous range on screen while the new one loads, so switching
    // Today/Week/Month never blanks the dashboard back to zero.
    placeholderData: keepPreviousData,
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

export type RefundRequest = {
  amountKobo: number;
  method: "bank-transfer" | "cash" | "paystack";
  note?: string;
};

export const recordPaymentRefund = ({
  paymentId,
  data,
}: {
  paymentId: string;
  data: RefundRequest;
}) =>
  api.post<RecordRefundResponse["body"]>(
    `/payments/${encodeURIComponent(paymentId)}/refunds`,
    data,
  );

export const useRecordPaymentRefund = () =>
  useMutation({
    mutationFn: recordPaymentRefund,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["payments"] });
      // A refund reopens the invoice balance, so everything downstream moves.
      void queryClient.invalidateQueries({ queryKey: ["invoices"] });
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["location-activity"] });
    },
  });

export const downloadPaymentReceipt = async (
  paymentId: string,
): Promise<Blob> =>
  api.download(`/payments/${encodeURIComponent(paymentId)}/receipt.pdf`);
