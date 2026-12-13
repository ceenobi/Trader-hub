import type { LocationPerformanceProduct } from "@/types";

const daysLabel = ({
  basis,
  daysOfStockLeft,
}: {
  basis: "velocity" | "no_sales" | "too_few_sales";
  daysOfStockLeft: number | null;
}): string => {
  if (basis === "no_sales") return "No sales";
  if (basis === "too_few_sales" || daysOfStockLeft === null) {
    return "Not enough sales";
  }
  return `${daysOfStockLeft} day${daysOfStockLeft === 1 ? "" : "s"} left`;
};

/** Short run-out label shared by the location table and stock cards. */
export const runOutLabel = (row?: LocationPerformanceProduct): string => {
  if (!row) return "Unavailable";
  return daysLabel(row);
};
