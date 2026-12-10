import type { StockTransferStatus } from "../types/product.js";

/**
 * Pure stock-transfer rules shared by the service and its unit tests:
 * which status allows which action, the human reference format, and how a
 * receipt with damaged/missing units is reconciled.
 */

export type TransferAction = "dispatch" | "receive" | "cancel";

const ACTION_REQUIRED_STATUS: Record<TransferAction, StockTransferStatus> = {
  dispatch: "requested",
  receive: "in_transit",
  cancel: "requested",
};

export const canApplyTransferAction = (
  status: StockTransferStatus,
  action: TransferAction,
): boolean => status === ACTION_REQUIRED_STATUS[action];

export const formatTransferReference = (sequence: number): string =>
  `TRF-${String(sequence).padStart(4, "0")}`;

export type ReceiptReconciliation =
  | {
      success: true;
      receivedQuantity: number;
      damagedQuantity: number;
      shortfallQuantity: number;
    }
  | { success: false; message: string };

export const reconcileTransferReceipt = (input: {
  sentQuantity: number;
  receivedQuantity: number;
  damagedQuantity: number;
}): ReceiptReconciliation => {
  const { sentQuantity, receivedQuantity, damagedQuantity } = input;
  if (!Number.isInteger(receivedQuantity) || receivedQuantity < 0) {
    return { success: false, message: "Enter how many units arrived." };
  }
  if (!Number.isInteger(damagedQuantity) || damagedQuantity < 0) {
    return { success: false, message: "Enter how many units arrived damaged." };
  }
  if (receivedQuantity + damagedQuantity > sentQuantity) {
    return {
      success: false,
      message: `Arrived and damaged units cannot exceed the ${sentQuantity} sent.`,
    };
  }
  return {
    success: true,
    receivedQuantity,
    damagedQuantity,
    shortfallQuantity: sentQuantity - receivedQuantity - damagedQuantity,
  };
};
