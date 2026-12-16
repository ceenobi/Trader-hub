import { describeRunOut, type VelocityEstimate } from "./sales-velocity.js";

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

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

/** Plain, escaped body for the daily owner low-stock email. */
export const lowStockAlertHtml = ({
  productName,
  locations,
}: {
  productName: string;
  locations: LowStockAlertLocation[];
}): string => {
  const items = locations
    .map(
      ({
        locationName,
        quantity,
        sellingUnit,
        estimate,
        threshold,
        leadTimeDays,
      }) =>
        `<li><strong>${escapeHtml(locationName)}</strong>: ${quantity} left (${escapeHtml(
          describeRunOut(estimate, sellingUnit),
        )}, threshold ${threshold}, restock takes ${leadTimeDays} day${
          leadTimeDays === 1 ? "" : "s"
        })</li>`,
    )
    .join("");
  return `<p><strong>${escapeHtml(productName)}</strong> needs attention.</p><ul>${items}</ul>`;
};
