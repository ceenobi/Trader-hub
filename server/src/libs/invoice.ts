import type { CustomerPriceProfile } from "../types/customer.js";
import type { InvoiceStatus } from "../types/invoice.js";

export type InvoiceLine = {
  catalogueUnitPriceKobo: number;
  unitPriceKobo: number;
  quantity: number;
};

export type PriceBreak = {
  minimumQuantity: number;
  unitPriceKobo: number;
};

export const computeLineTotalKobo = (
  unitPriceKobo: number,
  quantity: number,
): number => unitPriceKobo * quantity;

/**
 * Subtotal from agreed line prices, then discount (never below zero) and the
 * carried previous balance. The server is the only place these are computed.
 */
export const computeInvoiceTotals = ({
  items,
  discountKobo = 0,
  carriedBalanceKobo = 0,
}: {
  items: InvoiceLine[];
  discountKobo?: number;
  carriedBalanceKobo?: number;
}) => {
  const subtotalKobo = items.reduce(
    (total, item) => total + computeLineTotalKobo(item.unitPriceKobo, item.quantity),
    0,
  );
  const discount = Math.min(Math.max(discountKobo, 0), subtotalKobo);
  const totalKobo =
    subtotalKobo - discount + Math.max(carriedBalanceKobo, 0);

  return { subtotalKobo, discountKobo: discount, totalKobo };
};

export const resolveProfilePriceKobo = ({
  retailPriceKobo,
  semiWholesalePriceKobo,
  bulkImporterPriceKobo,
  profile,
}: {
  retailPriceKobo: number;
  semiWholesalePriceKobo?: number;
  bulkImporterPriceKobo?: number;
  profile: CustomerPriceProfile;
}): number => {
  if (profile === "semiWholesale") {
    return semiWholesalePriceKobo ?? retailPriceKobo;
  }
  if (profile === "bulkImporter") {
    return bulkImporterPriceKobo ?? retailPriceKobo;
  }
  return retailPriceKobo;
};

/** The highest qualifying quantity break wins; otherwise the base price. */
export const resolveQuantityPriceKobo = ({
  basePriceKobo,
  priceBreaks,
  quantity,
}: {
  basePriceKobo: number;
  priceBreaks: PriceBreak[];
  quantity: number;
}): number => {
  const applicable = priceBreaks
    .filter((priceBreak) => priceBreak.minimumQuantity <= quantity)
    .sort((left, right) => right.minimumQuantity - left.minimumQuantity)[0];

  return applicable ? applicable.unitPriceKobo : basePriceKobo;
};

/**
 * Settle a payment against open invoices, oldest first. The caller decides
 * which invoices are open and in what order; the surplus becomes credit.
 */
export const allocatePaymentKobo = (
  invoices: Array<{ id: string; balanceKobo: number }>,
  amountKobo: number,
): {
  allocations: Array<{ id: string; amountKobo: number }>;
  surplusKobo: number;
} => {
  let remaining = Math.max(0, amountKobo);
  const allocations: Array<{ id: string; amountKobo: number }> = [];

  for (const invoice of invoices) {
    if (remaining <= 0) break;
    if (invoice.balanceKobo <= 0) continue;

    const applied = Math.min(remaining, invoice.balanceKobo);
    allocations.push({ id: invoice.id, amountKobo: applied });
    remaining -= applied;
  }

  return { allocations, surplusKobo: remaining };
};

/** Status after money lands. Never call this for draft or void invoices. */
export const nextInvoiceStatus = (
  totalKobo: number,
  amountPaidKobo: number,
): InvoiceStatus => {
  if (amountPaidKobo <= 0) return "sent";
  return amountPaidKobo >= totalKobo ? "paid" : "partial";
};

/**
 * How much of a recorded payment settled bills and how much became customer
 * credit. Used when an offline payment is replayed: the original result is
 * returned instead of charging the customer twice.
 */
export const summarizeAllocation = (
  amountKobo: number,
  allocations: Array<{ amountKobo: number }>,
): { allocatedKobo: number; surplusKobo: number } => {
  const allocatedKobo = allocations.reduce(
    (sum, allocation) => sum + allocation.amountKobo,
    0,
  );
  return {
    allocatedKobo,
    surplusKobo: Math.max(0, amountKobo - allocatedKobo),
  };
};
