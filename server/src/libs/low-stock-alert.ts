import { describeRunOut, type VelocityEstimate } from "./sales-velocity.js";

/**
 * A readable location for owner-facing alerts. The trader knows locations by
 * name (and address), never by the database id.
 */
export const storeLocationName = ({
  location,
  address,
}: {
  location?: string | null;
  address?: string | null;
}): string => {
  const name = location?.trim();
  const street = address?.trim();
  if (name && street && name !== street) return `${name} · ${street}`;
  return name || street || "Unknown location";
};

export type LowStockAlertLocation = {
  locationName: string;
  quantity: number;
  sellingUnit: string;
  estimate: VelocityEstimate;
  threshold: number;
  leadTimeDays: number;
};

export type LowStockAlertLine = {
  locationName: string;
  quantity: number;
  sellingUnit: string;
  runOut: string;
  threshold: number;
  leadTimeDays: number;
};

/**
 * The facts each alert shows, so the run-out wording is computed once for the
 * branded email.
 */
export const lowStockAlertLines = (
  locations: LowStockAlertLocation[],
): LowStockAlertLine[] =>
  locations.map(
    ({
      locationName,
      quantity,
      sellingUnit,
      estimate,
      threshold,
      leadTimeDays,
    }) => ({
      locationName,
      quantity,
      sellingUnit,
      runOut: describeRunOut(estimate, sellingUnit),
      threshold,
      leadTimeDays,
    }),
  );
