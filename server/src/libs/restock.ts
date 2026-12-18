import type { VelocityEstimate } from "./sales-velocity.js";
import type { RestockReason } from "../types/purchase-order.js";

/** Extra days of cover to order on top of the location's lead time. */
export const RESTOCK_COVER_DAYS = 14;

/** Most suggestions one response returns, most urgent first. */
export const RESTOCK_SUGGESTION_LIMIT = 12;

/**
 * Why a location needs a restock, or null when it is healthy. Mirrors the
 * low-stock alert rules so suggestions and alerts agree.
 */
export const describeRestockNeed = ({
  quantity,
  threshold,
  leadTimeDays,
  estimate,
}: {
  quantity: number;
  threshold: number;
  leadTimeDays: number;
  estimate: VelocityEstimate;
}): RestockReason | null => {
  if (quantity <= 0) return "out_of_stock";
  if (
    estimate.daysOfStockLeft !== null &&
    estimate.daysOfStockLeft <= leadTimeDays
  ) {
    return "run_out_before_lead_time";
  }
  if (quantity <= threshold) return "below_threshold";
  return null;
};

/**
 * Units to order so stock covers the lead time plus a two-week buffer.
 * With a sales rate, the target is demand over that window; without one,
 * the honest fallback is twice the low-stock threshold. Open purchase
 * orders already on the way are subtracted so the same units are not
 * ordered twice. Returns 0 when incoming stock already covers the target.
 */
export const planRestockQuantity = ({
  quantity,
  threshold,
  leadTimeDays,
  estimate,
  incomingQuantity,
}: {
  quantity: number;
  threshold: number;
  leadTimeDays: number;
  estimate: VelocityEstimate;
  incomingQuantity: number;
}): number => {
  const velocityTarget =
    estimate.perDay > 0
      ? Math.ceil(estimate.perDay * (leadTimeDays + RESTOCK_COVER_DAYS))
      : 0;
  const target = Math.max(velocityTarget, threshold * 2);
  const covered =
    Math.max(0, quantity) + Math.max(0, incomingQuantity);
  return Math.max(0, Math.ceil(target - covered));
};

/** Out of stock first, then running out before the lead time, then low. */
export const restockUrgencyRank = (reason: RestockReason): number => {
  if (reason === "out_of_stock") return 0;
  if (reason === "run_out_before_lead_time") return 1;
  return 2;
};
