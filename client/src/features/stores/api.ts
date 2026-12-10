import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  ArchiveStoreResponse,
  CreateStoreResponse,
  DeleteStoreResponse,
  SetDefaultStoreResponse,
  StoreListResponse,
  UpdateStoreRequest,
  UpdateStoreResponse,
} from "@/types";

export const getStoresQuery = (archived = false) =>
  queryOptions({
    queryKey: archived ? ["tenant-stores", "archived"] : ["tenant-stores"],
    queryFn: () =>
      api.get<StoreListResponse["body"]>(
        archived ? "/stores?archived=true" : "/stores",
      ),
  });

export const useStores = (archived = false) => useQuery(getStoresQuery(archived));

const invalidateLocationQueries = () => {
  void queryClient.invalidateQueries({ queryKey: ["tenant-stores"] });
  void queryClient.invalidateQueries({ queryKey: ["products"] });
  void queryClient.invalidateQueries({ queryKey: ["transfers"] });
};

export const createLocation = (data: {
  businessName: string;
  category: string[];
  address: string;
  store: { shop: "shop" | "warehouse"; location: string; landmark: string };
  lowStockThreshold?: number;
}) => api.post<CreateStoreResponse["body"]>("/stores", data);

export const useCreateLocation = () =>
  useMutation({
    mutationFn: createLocation,
    onSuccess: invalidateLocationQueries,
  });

export const updateStore = ({
  storeId,
  data,
}: {
  storeId: string;
  data: UpdateStoreRequest;
}) =>
  api.patch<UpdateStoreResponse["body"]>(
    `/stores/${encodeURIComponent(storeId)}`,
    data,
  );

export const useUpdateStore = () =>
  useMutation({
    mutationFn: updateStore,
    onSuccess: invalidateLocationQueries,
  });

export const deleteStore = (storeId: string) =>
  api.delete<DeleteStoreResponse["body"]>(
    `/stores/${encodeURIComponent(storeId)}`,
  );

export const useDeleteStore = () =>
  useMutation({
    mutationFn: deleteStore,
    onSuccess: invalidateLocationQueries,
  });

export const setDefaultStore = (storeId: string) =>
  api.patch<SetDefaultStoreResponse["body"]>(
    `/stores/${encodeURIComponent(storeId)}/default`,
    {},
  );

export const useSetDefaultStore = () =>
  useMutation({
    mutationFn: setDefaultStore,
    onSuccess: invalidateLocationQueries,
  });

export const archiveStore = ({
  storeId,
  archived,
}: {
  storeId: string;
  archived: boolean;
}) =>
  api.patch<ArchiveStoreResponse["body"]>(
    `/stores/${encodeURIComponent(storeId)}/archive`,
    { archived },
  );

export const useArchiveStore = () =>
  useMutation({
    mutationFn: archiveStore,
    onSuccess: invalidateLocationQueries,
  });
