import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  CustomerDetailResponse,
  CustomerListResponse,
  CustomerResponse,
  CustomerStatementLinkResponse,
  ReceivablesAgingResponse,
} from "@/types";

export type CustomerFormValues = {
  name: string;
  phone: string;
  email?: string;
  notes?: string;
  priceProfile: "retail" | "semiWholesale" | "bulkImporter";
  creditLimitKobo?: number | null;
};

export type CustomerListParams = {
  search?: string;
  profile?: "retail" | "semiWholesale" | "bulkImporter";
  balance?: "all" | "owing" | "settled";
  page?: number;
  limit?: number;
};

const buildCustomersPath = (params: CustomerListParams = {}): string => {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.profile) query.set("profile", params.profile);
  if (params.balance && params.balance !== "all") {
    query.set("balance", params.balance);
  }
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const search = query.toString();
  return search ? `/customers?${search}` : "/customers";
};

export const getCustomersQuery = (params: CustomerListParams = {}) =>
  queryOptions({
    queryKey: ["customers", params],
    queryFn: () =>
      api.get<CustomerListResponse["body"]>(buildCustomersPath(params)),
  });

export const useCustomers = (params: CustomerListParams = {}) =>
  useQuery(getCustomersQuery(params));

/** How old the money customers owe is: current, 1-30, 31-60, 60+ days. */
export const getReceivablesAgingQuery = () =>
  queryOptions({
    queryKey: ["customers", "aging"],
    queryFn: () =>
      api.get<ReceivablesAgingResponse["body"]>("/customers/aging"),
    staleTime: 60 * 1000,
  });

export const useReceivablesAging = () => useQuery(getReceivablesAgingQuery());

export const getCustomerQuery = (customerId: string) =>
  queryOptions({
    queryKey: ["customers", customerId],
    queryFn: () =>
      api.get<CustomerDetailResponse["body"]>(
        `/customers/${encodeURIComponent(customerId)}`,
      ),
    enabled: Boolean(customerId),
  });

export const useCustomer = (customerId: string) =>
  useQuery(getCustomerQuery(customerId));

const invalidateCustomers = () => {
  void queryClient.invalidateQueries({ queryKey: ["customers"] });
  void queryClient.invalidateQueries({ queryKey: ["invoices"] });
};

export const createCustomer = (data: CustomerFormValues) =>
  api.post<CustomerResponse["body"]>("/customers", data);

export const useCreateCustomer = () =>
  useMutation({ mutationFn: createCustomer, onSuccess: invalidateCustomers });

export const updateCustomer = ({
  customerId,
  data,
}: {
  customerId: string;
  data: Partial<CustomerFormValues>;
}) =>
  api.patch<CustomerResponse["body"]>(
    `/customers/${encodeURIComponent(customerId)}`,
    data,
  );

export const useUpdateCustomer = () =>
  useMutation({ mutationFn: updateCustomer, onSuccess: invalidateCustomers });

export const deleteCustomer = (customerId: string) =>
  api.delete<Record<string, never>>(
    `/customers/${encodeURIComponent(customerId)}`,
  );

export const useDeleteCustomer = () =>
  useMutation({ mutationFn: deleteCustomer, onSuccess: invalidateCustomers });

/** Issues a fresh statement link; the previous link stops working. */
export const rotateCustomerStatementLink = (customerId: string) =>
  api.post<CustomerStatementLinkResponse["body"]>(
    `/customers/${encodeURIComponent(customerId)}/statement-link/rotate`,
    {},
  );

export const useRotateCustomerStatementLink = () =>
  useMutation({
    mutationFn: rotateCustomerStatementLink,
    onSuccess: (response, customerId) => {
      queryClient.setQueryData<CustomerDetailResponse["body"]>(
        ["customers", customerId],
        (current) =>
          current
            ? { ...current, statementUrl: response.body.statementUrl }
            : current,
      );
    },
  });
