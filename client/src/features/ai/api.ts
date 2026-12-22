import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  AiOrderDraftRequest,
  AiOrderDraftResponse,
  SetAiOrderCaptureRequest,
  SetAiOrderCaptureResponse,
} from "@/types";

/** Turns pasted order text into a reviewable draft. Issues nothing. */
export const requestOrderDraft = (input: AiOrderDraftRequest) =>
  api.post<AiOrderDraftResponse["body"]>("/ai/order-draft", input);

export const useOrderDraft = () =>
  useMutation({ mutationFn: requestOrderDraft });

export const setAiOrderCapture = (input: SetAiOrderCaptureRequest) =>
  api.patch<SetAiOrderCaptureResponse["body"]>("/tenant/ai", input);

export const useSetAiOrderCapture = () =>
  useMutation({
    mutationFn: setAiOrderCapture,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenant-summary"] });
    },
  });
