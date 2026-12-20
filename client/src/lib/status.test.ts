import { describe, expect, it } from "vitest";
import {
  INVOICE_STATUS_CLASSES,
  INVOICE_STATUS_LABELS,
  PAYMENT_STATUS_CLASSES,
  PAYMENT_STATUS_LABELS,
  STOCK_STATUS_LABELS,
  STOCK_TONE_BAR,
  STOCK_TONE_CLASSES,
  STOCK_TONE_PANEL,
  STOCK_TONE_TEXT,
  TRANSFER_CARRIER_LABELS,
  TRANSFER_EVENT_LABELS,
  TRANSFER_STATUS_CLASSES,
  TRANSFER_STATUS_LABELS,
} from "./status";

describe("status presentation maps", () => {
  it("labels every stock state and gives each a distinct tone", () => {
    expect(Object.keys(STOCK_STATUS_LABELS)).toEqual(["healthy", "low", "out"]);
    for (const status of ["healthy", "low", "out"] as const) {
      expect(STOCK_STATUS_LABELS[status].length).toBeGreaterThan(0);
      expect(STOCK_TONE_CLASSES[status]).toContain("text-status");
      expect(STOCK_TONE_TEXT[status]).toContain("text-status");
      expect(STOCK_TONE_PANEL[status]).toContain("bg-status");
      expect(STOCK_TONE_BAR[status]).toContain("bg-status");
    }
    expect(new Set(Object.values(STOCK_TONE_CLASSES)).size).toBe(3);
  });

  it("labels every transfer state, event and carrier", () => {
    expect(Object.keys(TRANSFER_STATUS_LABELS)).toEqual([
      "requested",
      "in_transit",
      "received",
      "cancelled",
    ]);
    expect(Object.keys(TRANSFER_STATUS_CLASSES)).toEqual(Object.keys(TRANSFER_STATUS_LABELS));
    expect(Object.keys(TRANSFER_EVENT_LABELS)).toEqual([
      "requested",
      "dispatched",
      "received",
      "cancelled",
    ]);
    expect(TRANSFER_CARRIER_LABELS).toEqual({
      own_staff: "Own staff",
      dispatch_rider: "Dispatch rider",
    });
  });

  it("labels every invoice and payment state", () => {
    expect(Object.keys(INVOICE_STATUS_LABELS)).toEqual([
      "draft",
      "sent",
      "partial",
      "paid",
      "carried",
      "void",
    ]);
    expect(Object.keys(INVOICE_STATUS_CLASSES)).toEqual(
      Object.keys(INVOICE_STATUS_LABELS),
    );
    expect(Object.keys(PAYMENT_STATUS_LABELS)).toEqual([
      "succeeded",
      "pending",
      "failed",
      "reversed",
    ]);
    expect(Object.keys(PAYMENT_STATUS_CLASSES)).toEqual(
      Object.keys(PAYMENT_STATUS_LABELS),
    );
  });
});
