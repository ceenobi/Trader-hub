import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  AdjustStockRequest,
  AdjustStockResponse,
  LocationActivityResponse,
  StocktakeRequest,
  StocktakeResponse,
} from "@/types";

const invalidateLocationStock = (storeId?: string) => {
  void queryClient.invalidateQueries({ queryKey: ["products"] });
  void queryClient.invalidateQueries({ queryKey: ["tenant-stores"] });
  void queryClient.invalidateQueries({ queryKey: ["notifications"] });
  if (storeId) {
    void queryClient.invalidateQueries({
      queryKey: ["location-activity", storeId],
    });
  }
};

export const adjustStock = ({
  storeId,
  data,
}: {
  storeId: string;
  data: AdjustStockRequest;
}) =>
  api.post<AdjustStockResponse["body"]>(
    `/stores/${encodeURIComponent(storeId)}/adjustments`,
    data,
  );

export const useAdjustStock = (storeId?: string) =>
  useMutation({
    mutationFn: (data: AdjustStockRequest) =>
      adjustStock({ storeId: storeId ?? "", data }),
    onSuccess: () => invalidateLocationStock(storeId),
  });

export const stocktake = ({
  storeId,
  data,
}: {
  storeId: string;
  data: StocktakeRequest;
}) =>
  api.post<StocktakeResponse["body"]>(
    `/stores/${encodeURIComponent(storeId)}/stocktake`,
    data,
  );

export const useStocktake = (storeId?: string) =>
  useMutation({
    mutationFn: (data: StocktakeRequest) =>
      stocktake({ storeId: storeId ?? "", data }),
    onSuccess: () => invalidateLocationStock(storeId),
  });

export const getLocationActivityQuery = (storeId: string) =>
  queryOptions({
    queryKey: ["location-activity", storeId],
    queryFn: () =>
      api.get<LocationActivityResponse["body"]>(
        `/stores/${encodeURIComponent(storeId)}/activity`,
      ),
    enabled: Boolean(storeId),
  });

export const useLocationActivity = (storeId: string) =>
  useQuery(getLocationActivityQuery(storeId));
