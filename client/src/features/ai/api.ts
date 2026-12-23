import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  AiOrderDraftRequest,
  AiOrderDraftResponse,
  SetAiOrderCaptureRequest,
  SetAiOrderCaptureResponse,
  PurchaseReceiptDraftResponse,
} from "@/types";
/** Turns pasted order text into a reviewable draft. Issues nothing. */
export const requestOrderDraft = (input: AiOrderDraftRequest) =>
  api.post<AiOrderDraftResponse["body"]>("/ai/order-draft", input);

export const useOrderDraft = () =>
  useMutation({ mutationFn: requestOrderDraft });

/** Same draft, read from a photo of the order (not stored server-side). */
export const requestOrderPhotoDraft = (input: {
  photo: string;
  storeId: string;
}) => api.post<AiOrderDraftResponse["body"]>("/ai/order-draft/photo", input);

export const useOrderPhotoDraft = () =>
  useMutation({ mutationFn: requestOrderPhotoDraft });

/** Same draft, from a recorded note (transcribed server-side, not stored). */
export const requestOrderVoiceDraft = (input: {
  audio: string;
  storeId: string;
}) => api.post<AiOrderDraftResponse["body"]>("/ai/order-draft/voice", input);

export const useOrderVoiceDraft = () =>
  useMutation({ mutationFn: requestOrderVoiceDraft });

/** Confirmed draft lines: the server learns this business's vocabulary. */
export const reportOrderDraftChoices = (
  matches: Array<{ rawName: string; productId: string }>,
) => api.post<{ learned: number }>("/ai/order-feedback", { matches });

/** Reads a supplier receipt photo into suggested quantities for one PO. */
export const usePurchaseReceiptDraft = () =>
  useMutation({
    mutationFn: (input: { purchaseOrderId: string; photo: string }) =>
      api.post<PurchaseReceiptDraftResponse["body"]>(
        "/ai/purchase-receipt-draft",
        input,
      ),
  });

export const setAiOrderCapture = (input: SetAiOrderCaptureRequest) =>
  api.patch<SetAiOrderCaptureResponse["body"]>("/tenant/ai", input);

export const useSetAiOrderCapture = () =>
  useMutation({
    mutationFn: setAiOrderCapture,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenant-summary"] });
    },
  });
