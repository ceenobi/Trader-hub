import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  CancelStockTransferRequest,
  CreateStockTransferRequest,
  DispatchStockTransferRequest,
  ReceiveStockTransferRequest,
  StockTransferDetailResponse,
  StockTransferListResponse,
  StockTransferResponse,
  TransferSuggestionListResponse,
} from "@/types";

export const getTransfersQuery = () =>
  queryOptions({
    queryKey: ["transfers"],
    queryFn: () =>
      api.get<StockTransferListResponse["body"]>("/transfers"),
  });

export const useTransfers = () => useQuery(getTransfersQuery());

export const getTransferSuggestionsQuery = () =>
  queryOptions({
    queryKey: ["transfers", "suggestions"],
    queryFn: () =>
      api.get<TransferSuggestionListResponse["body"]>("/transfers/suggestions"),
  });

export const useTransferSuggestions = () =>
  useQuery(getTransferSuggestionsQuery());

export const getTransferQuery = (transferId: string) =>
  queryOptions({
    queryKey: ["transfer", transferId],
    queryFn: () =>
      api.get<StockTransferDetailResponse["body"]>(
        `/transfers/${encodeURIComponent(transferId)}`,
      ),
  });

export const useTransfer = (transferId: string) =>
  useQuery({ ...getTransferQuery(transferId), enabled: Boolean(transferId) });

const invalidateTransferQueries = () => {
  void queryClient.invalidateQueries({ queryKey: ["transfers"] });
  void queryClient.invalidateQueries({ queryKey: ["transfer"] });
  void queryClient.invalidateQueries({ queryKey: ["products"] });
  void queryClient.invalidateQueries({ queryKey: ["product"] });
  void queryClient.invalidateQueries({ queryKey: ["notifications"] });
};

export const createTransfer = (data: CreateStockTransferRequest) =>
  api.post<StockTransferResponse["body"]>("/transfers", data);

export const useCreateTransfer = () =>
  useMutation({
    mutationFn: createTransfer,
    onSuccess: invalidateTransferQueries,
  });

export const dispatchTransfer = ({
  transferId,
  data,
}: {
  transferId: string;
  data: DispatchStockTransferRequest;
}) =>
  api.patch<StockTransferResponse["body"]>(
    `/transfers/${encodeURIComponent(transferId)}/dispatch`,
    data,
  );

export const useDispatchTransfer = () =>
  useMutation({
    mutationFn: dispatchTransfer,
    onSuccess: invalidateTransferQueries,
  });

export const receiveTransfer = ({
  transferId,
  data,
}: {
  transferId: string;
  data: ReceiveStockTransferRequest;
}) =>
  api.patch<StockTransferResponse["body"]>(
    `/transfers/${encodeURIComponent(transferId)}/received`,
    data,
  );

export const useReceiveTransfer = () =>
  useMutation({
    mutationFn: receiveTransfer,
    onSuccess: invalidateTransferQueries,
  });

export const cancelTransfer = ({
  transferId,
  data,
}: {
  transferId: string;
  data: CancelStockTransferRequest;
}) =>
  api.patch<StockTransferResponse["body"]>(
    `/transfers/${encodeURIComponent(transferId)}/cancel`,
    data,
  );

export const useCancelTransfer = () =>
  useMutation({
    mutationFn: cancelTransfer,
    onSuccess: invalidateTransferQueries,
  });
