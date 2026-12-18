import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  CancelPurchaseOrderRequest,
  CreatePurchaseOrderRequest,
  PurchaseOrderDetailResponse,
  PurchaseOrderListResponse,
  PurchaseOrderStatus,
  ReceivePurchaseOrderRequest,
  RestockSuggestionListResponse,
  ReturnPurchaseOrderRequest,
  UpdatePurchaseOrderRequest,
} from "@/types";

export type PurchaseOrderListParams = {
  search?: string;
  status?: PurchaseOrderStatus;
  supplierId?: string;
  page?: number;
  limit?: number;
};

const buildPurchaseOrdersPath = (
  params: PurchaseOrderListParams = {},
): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const search = query.toString();
  return search ? `/purchase-orders?${search}` : "/purchase-orders";
};

export const getPurchaseOrdersQuery = (
  params: PurchaseOrderListParams = {},
) =>
  queryOptions({
    queryKey: ["purchase-orders", params],
    queryFn: () =>
      api.get<PurchaseOrderListResponse["body"]>(
        buildPurchaseOrdersPath(params),
      ),
  });

export const usePurchaseOrders = (params: PurchaseOrderListParams = {}) =>
  useQuery(getPurchaseOrdersQuery(params));

export const getRestockSuggestionsQuery = () =>
  queryOptions({
    queryKey: ["purchase-orders", "suggestions"],
    queryFn: () =>
      api.get<RestockSuggestionListResponse["body"]>(
        "/purchase-orders/suggestions",
      ),
  });

export const useRestockSuggestions = () =>
  useQuery(getRestockSuggestionsQuery());

export const getPurchaseOrderQuery = (purchaseOrderId: string) =>
  queryOptions({
    queryKey: ["purchase-orders", purchaseOrderId],
    queryFn: () =>
      api.get<PurchaseOrderDetailResponse["body"]>(
        `/purchase-orders/${encodeURIComponent(purchaseOrderId)}`,
      ),
    enabled: Boolean(purchaseOrderId),
  });

export const usePurchaseOrder = (purchaseOrderId: string) =>
  useQuery(getPurchaseOrderQuery(purchaseOrderId));

const invalidatePurchaseOrders = () => {
  void queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
  void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
};

const invalidateAfterReceipt = () => {
  invalidatePurchaseOrders();
  void queryClient.invalidateQueries({ queryKey: ["products"] });
  void queryClient.invalidateQueries({ queryKey: ["location-activity"] });
};

export const createPurchaseOrder = (data: CreatePurchaseOrderRequest) =>
  api.post<PurchaseOrderDetailResponse["body"]>("/purchase-orders", data);

export const useCreatePurchaseOrder = () =>
  useMutation({
    mutationFn: createPurchaseOrder,
    onSuccess: invalidatePurchaseOrders,
  });

export const updatePurchaseOrder = ({
  purchaseOrderId,
  data,
}: {
  purchaseOrderId: string;
  data: UpdatePurchaseOrderRequest;
}) =>
  api.patch<PurchaseOrderDetailResponse["body"]>(
    `/purchase-orders/${encodeURIComponent(purchaseOrderId)}`,
    data,
  );

export const useUpdatePurchaseOrder = () =>
  useMutation({
    mutationFn: updatePurchaseOrder,
    onSuccess: invalidatePurchaseOrders,
  });

export const orderPurchaseOrder = (purchaseOrderId: string) =>
  api.post<PurchaseOrderDetailResponse["body"]>(
    `/purchase-orders/${encodeURIComponent(purchaseOrderId)}/order`,
    {},
  );

export const useOrderPurchaseOrder = () =>
  useMutation({
    mutationFn: orderPurchaseOrder,
    onSuccess: invalidatePurchaseOrders,
  });

export const receivePurchaseOrder = ({
  purchaseOrderId,
  data,
}: {
  purchaseOrderId: string;
  data: ReceivePurchaseOrderRequest;
}) =>
  api.post<PurchaseOrderDetailResponse["body"]>(
    `/purchase-orders/${encodeURIComponent(purchaseOrderId)}/receive`,
    data,
  );

export const useReceivePurchaseOrder = () =>
  useMutation({
    mutationFn: receivePurchaseOrder,
    onSuccess: invalidateAfterReceipt,
  });

export const cancelPurchaseOrder = ({
  purchaseOrderId,
  data,
}: {
  purchaseOrderId: string;
  data: CancelPurchaseOrderRequest;
}) =>
  api.post<PurchaseOrderDetailResponse["body"]>(
    `/purchase-orders/${encodeURIComponent(purchaseOrderId)}/cancel`,
    data,
  );

export const useCancelPurchaseOrder = () =>
  useMutation({
    mutationFn: cancelPurchaseOrder,
    onSuccess: invalidatePurchaseOrders,
  });

export const returnPurchaseOrder = ({
  purchaseOrderId,
  data,
}: {
  purchaseOrderId: string;
  data: ReturnPurchaseOrderRequest;
}) =>
  api.post<PurchaseOrderDetailResponse["body"]>(
    `/purchase-orders/${encodeURIComponent(purchaseOrderId)}/return`,
    data,
  );

export const useReturnPurchaseOrder = () =>
  useMutation({
    mutationFn: returnPurchaseOrder,
    onSuccess: invalidateAfterReceipt,
  });
