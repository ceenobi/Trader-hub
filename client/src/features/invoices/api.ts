import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { track } from "@/lib/analytics";
import { queryClient } from "@/lib/utils";
import type {
  CreateInvoiceRequest,
  CreateInvoiceResponse,
  InvoiceDetailResponse,
  InvoiceListResponse,
  InvoicePaymentResponse,
  InvoiceStatus,
} from "@/types";

export type InvoiceListParams = {
  search?: string;
  customerId?: string;
  storeId?: string;
  status?: InvoiceStatus;
  page?: number;
  limit?: number;
};

const buildInvoicesPath = (params: InvoiceListParams = {}): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const search = query.toString();
  return search ? `/invoices?${search}` : "/invoices";
};

export const getInvoicesQuery = (params: InvoiceListParams = {}) =>
  queryOptions({
    queryKey: ["invoices", params],
    queryFn: () => api.get<InvoiceListResponse["body"]>(buildInvoicesPath(params)),
  });

export const useInvoices = (
  params: InvoiceListParams = {},
  options: { enabled?: boolean } = {},
) => useQuery({ ...getInvoicesQuery(params), enabled: options.enabled });

export const getInvoiceQuery = (invoiceId: string) =>
  queryOptions({
    queryKey: ["invoices", invoiceId],
    queryFn: () =>
      api.get<InvoiceDetailResponse["body"]>(
        `/invoices/${encodeURIComponent(invoiceId)}`,
      ),
    enabled: Boolean(invoiceId),
  });

export const useInvoice = (invoiceId: string) =>
  useQuery(getInvoiceQuery(invoiceId));

const invalidateInvoices = () => {
  void queryClient.invalidateQueries({ queryKey: ["invoices"] });
  void queryClient.invalidateQueries({ queryKey: ["customers"] });
  void queryClient.invalidateQueries({ queryKey: ["products"] });
  void queryClient.invalidateQueries({ queryKey: ["location-activity"] });
  void queryClient.invalidateQueries({ queryKey: ["notifications"] });
};

export const createInvoice = (data: CreateInvoiceRequest) =>
  api.post<CreateInvoiceResponse["body"]>("/invoices", data);

export const useCreateInvoice = () =>
  useMutation({
    mutationFn: createInvoice,
    onSuccess: (_response, variables) => {
      track("invoice_issued", {
        itemCount: variables.items.length,
        hasDiscount: (variables.discountKobo ?? 0) > 0,
        carriesBalance: variables.carryPreviousBalance === true,
      });
      invalidateInvoices();
    },
  });

export const recordInvoicePayment = ({
  invoiceId,
  data,
}: {
  invoiceId: string;
  data: {
    amountKobo: number;
    method: "cash" | "manual";
    note?: string;
    idempotencyKey?: string;
  };
}) =>
  api.post<InvoicePaymentResponse["body"]>(
    `/invoices/${encodeURIComponent(invoiceId)}/payments`,
    data,
  );

export const useRecordInvoicePayment = () =>
  useMutation({
    mutationFn: recordInvoicePayment,
    onSuccess: (_response, variables) => {
      // No amounts: analytics never records invoice contents.
      track("payment_recorded", { method: variables.data.method });
      invalidateInvoices();
    },
  });

export const voidInvoice = (invoiceId: string) =>
  api.post<Record<string, never>>(
    `/invoices/${encodeURIComponent(invoiceId)}/void`,
    {},
  );

export const useVoidInvoice = () =>
  useMutation({ mutationFn: voidInvoice, onSuccess: invalidateInvoices });

export const rotateInvoiceToken = (invoiceId: string) =>
  api.post<{ token: string; payUrl: string }>(
    `/invoices/${encodeURIComponent(invoiceId)}/rotate-token`,
    {},
  );

export const useRotateInvoiceToken = () =>
  useMutation({ mutationFn: rotateInvoiceToken, onSuccess: invalidateInvoices });
