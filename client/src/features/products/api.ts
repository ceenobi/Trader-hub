import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  ArchiveProductResponse,
  CreateProductResponse,
  ProductDetailResponse,
  ProductListResponse,
  ProductSalesResponse,
  ProductSellingUnit,
  ProductSortField,
  ProductStockFilter,
  UpdateProductRequest,
  UpdateProductResponse,
} from "@/types";

export type ListProductsParams = {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  sellingUnit?: ProductSellingUnit;
  storeId?: string;
  minPriceKobo?: number;
  maxPriceKobo?: number;
  stockStatus?: ProductStockFilter;
  archived?: boolean;
  sort?: ProductSortField;
  order?: "asc" | "desc";
};

const PARAM_KEYS = [
  "page",
  "limit",
  "search",
  "category",
  "sellingUnit",
  "storeId",
  "minPriceKobo",
  "maxPriceKobo",
  "stockStatus",
  "archived",
  "sort",
  "order",
] as const satisfies ReadonlyArray<keyof ListProductsParams>;

export const buildProductsPath = (params: ListProductsParams = {}): string => {
  const query = new URLSearchParams();
  for (const key of PARAM_KEYS) {
    const value = params[key];
    if (value !== undefined && value !== "") {
      query.set(key, String(value));
    }
  }
  const search = query.toString();
  return search ? `/products?${search}` : "/products";
};

export const getAllProductsForStore = async (storeId: string) => {
  const limit = 100;
  const firstPage = await api.get<ProductListResponse["body"]>(
    buildProductsPath({ storeId, page: 1, limit }),
  );
  const remainingPages = await Promise.all(
    Array.from(
      { length: Math.max(0, firstPage.body.pagination.totalPages - 1) },
      (_, index) =>
        api.get<ProductListResponse["body"]>(
          buildProductsPath({ storeId, page: index + 2, limit }),
        ),
    ),
  );

  return [firstPage, ...remainingPages].flatMap(
    (response) => response.body.items,
  );
};

export const getProductsForStoreQuery = (storeId: string) =>
  queryOptions({
    queryKey: ["products", "location-detail", storeId],
    queryFn: () => getAllProductsForStore(storeId),
    enabled: Boolean(storeId),
  });

export const getProductsQuery = (params: ListProductsParams = {}) =>
  queryOptions({
    queryKey: ["products", params],
    queryFn: () =>
      api.get<ProductListResponse["body"]>(buildProductsPath(params)),
  });

export const useProducts = (
  params: ListProductsParams = {},
  options: { enabled?: boolean } = {},
) => useQuery({ ...getProductsQuery(params), enabled: options.enabled });

export const getProductQuery = (productId: string) =>
  queryOptions({
    queryKey: ["product", productId],
    queryFn: () =>
      api.get<ProductDetailResponse["body"]>(
        `/products/${encodeURIComponent(productId)}`,
      ),
    enabled: Boolean(productId),
  });

export const useProduct = (productId: string) =>
  useQuery(getProductQuery(productId));

export const getProductSalesQuery = (productId: string) =>
  queryOptions({
    queryKey: ["product", productId, "sales"],
    queryFn: () =>
      api.get<ProductSalesResponse["body"]>(
        `/products/${encodeURIComponent(productId)}/sales`,
      ),
    enabled: Boolean(productId),
  });

export const useProductSales = (productId: string) =>
  useQuery(getProductSalesQuery(productId));

export type UpdateProductVariables = {
  productId: string;
  data: UpdateProductRequest;
};

export const updateProduct = ({ productId, data }: UpdateProductVariables) =>
  api.patch<UpdateProductResponse["body"]>(
    `/products/${encodeURIComponent(productId)}`,
    data,
  );

export const useUpdateProduct = () =>
  useMutation({
    mutationFn: updateProduct,
    onSuccess: (_response, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ["product", variables.productId],
      });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

export type DeleteProductVariables = {
  productId: string;
  purge?: boolean;
};

export const deleteProduct = ({ productId, purge = false }: DeleteProductVariables) =>
  api.delete<ArchiveProductResponse["body"]>(
    `/products/${encodeURIComponent(productId)}${purge ? "?purge=true" : ""}`,
  );

export const useDeleteProduct = () =>
  useMutation({
    mutationFn: deleteProduct,
    onSuccess: (_response, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.removeQueries({
        queryKey: ["product", variables.productId],
      });
    },
  });

export const restoreProduct = (productId: string) =>
  api.post<CreateProductResponse["body"]>(
    `/products/${encodeURIComponent(productId)}/restore`,
    {},
  );

export const useRestoreProduct = () =>
  useMutation({
    mutationFn: restoreProduct,
    onSuccess: (_response, productId) => {
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["product", productId] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
