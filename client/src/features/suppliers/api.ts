import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  SupplierDetailResponse,
  SupplierListResponse,
  SupplierResponse,
} from "@/types";

export type SupplierFormValues = {
  name: string;
  phone: string;
  email?: string;
  address?: string;
  notes?: string;
};

export type SupplierListParams = {
  search?: string;
  status?: "all" | "active" | "inactive";
  page?: number;
  limit?: number;
};

const buildSuppliersPath = (params: SupplierListParams = {}): string => {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.status && params.status !== "all") {
    query.set("status", params.status);
  }
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const search = query.toString();
  return search ? `/suppliers?${search}` : "/suppliers";
};

export const getSuppliersQuery = (params: SupplierListParams = {}) =>
  queryOptions({
    queryKey: ["suppliers", params],
    queryFn: () =>
      api.get<SupplierListResponse["body"]>(buildSuppliersPath(params)),
  });

export const useSuppliers = (params: SupplierListParams = {}) =>
  useQuery(getSuppliersQuery(params));

export const getSupplierQuery = (supplierId: string) =>
  queryOptions({
    queryKey: ["suppliers", supplierId],
    queryFn: () =>
      api.get<SupplierDetailResponse["body"]>(
        `/suppliers/${encodeURIComponent(supplierId)}`,
      ),
    enabled: Boolean(supplierId),
  });

export const useSupplier = (supplierId: string) =>
  useQuery(getSupplierQuery(supplierId));

const invalidateSuppliers = () => {
  void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
};

export const createSupplier = (data: SupplierFormValues) =>
  api.post<SupplierResponse["body"]>("/suppliers", data);

export const useCreateSupplier = () =>
  useMutation({ mutationFn: createSupplier, onSuccess: invalidateSuppliers });

export const updateSupplier = ({
  supplierId,
  data,
}: {
  supplierId: string;
  data: Partial<SupplierFormValues> & { isActive?: boolean };
}) =>
  api.patch<SupplierResponse["body"]>(
    `/suppliers/${encodeURIComponent(supplierId)}`,
    data,
  );

export const useUpdateSupplier = () =>
  useMutation({ mutationFn: updateSupplier, onSuccess: invalidateSuppliers });

export const deactivateSupplier = (supplierId: string) =>
  api.delete<Record<string, never>>(
    `/suppliers/${encodeURIComponent(supplierId)}`,
  );

export const useDeactivateSupplier = () =>
  useMutation({ mutationFn: deactivateSupplier, onSuccess: invalidateSuppliers });
