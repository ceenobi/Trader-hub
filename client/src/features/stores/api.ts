import { useMemo } from "react";
import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  ArchiveStoreResponse,
  CreateStoreResponse,
  DeleteStoreResponse,
  LocationPerformanceResponse,
  ProductUploadResponse,
  SetDefaultStoreResponse,
  StoreCategory,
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

/**
 * The store lists open on: the main (default) location, else the first one.
 * Pair it with a filter value that stays `null` until the trader picks a
 * location, so an explicit "All locations" is never overridden.
 */
export const useDefaultStoreId = () => {
  const storesQuery = useStores();
  const defaultStoreId = useMemo(() => {
    const stores = storesQuery.data?.body ?? [];
    return (stores.find((store) => store.isDefault) ?? stores[0])?._id ?? "";
  }, [storesQuery.data]);
  return { storesQuery, defaultStoreId };
};

export const getLocationPerformanceQuery = (storeId: string) =>
  queryOptions({
    queryKey: ["location", storeId, "performance"],
    queryFn: () =>
      api.get<LocationPerformanceResponse["body"]>(
        `/stores/${encodeURIComponent(storeId)}/performance`,
      ),
    enabled: Boolean(storeId),
  });

export const useLocationPerformance = (storeId: string) =>
  useQuery(getLocationPerformanceQuery(storeId));

const invalidateLocationQueries = () => {
  void queryClient.invalidateQueries({ queryKey: ["tenant-stores"] });
  void queryClient.invalidateQueries({ queryKey: ["products"] });
  void queryClient.invalidateQueries({ queryKey: ["transfers"] });
  void queryClient.invalidateQueries({ queryKey: ["notifications"] });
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

const fileToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read the selected logo."));
    };
    reader.onerror = () => reject(new Error("Could not read the selected logo."));
    reader.readAsDataURL(file);
  });

/** Uploads a business logo to the tenant's business folder (not the product folder). */
export const uploadBusinessLogo = async (
  file: File,
): Promise<{ url: string; publicId: string }> => {
  const response = await api.post<ProductUploadResponse["body"]>("/upload", {
    files: [await fileToDataUrl(file)],
    purpose: "business-logo",
  });
  const image = response.body[0];
  if (!image) throw new Error("The logo could not be uploaded.");
  return { url: image.url, publicId: image.publicId };
};

export type BusinessProfileUpdate = {
  businessName?: string;
  category?: StoreCategory[];
  address?: string;
  logo?: { url: string; publicId: string } | null;
};

export const updateBusinessProfile = (data: BusinessProfileUpdate) =>
  api.patch<BusinessProfileUpdate>("/tenant/profile", data);

export const useUpdateBusinessProfile = () =>
  useMutation({
    mutationFn: updateBusinessProfile,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenant-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["session"] });
    },
  });
