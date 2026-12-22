import type { PickListItem } from "@/types";

const STORAGE_PREFIX = "ownashop:pick-list:";

export const pickListStorageKey = (scope: string) =>
  `${STORAGE_PREFIX}${scope}`;

/**
 * Keep only keys that still belong to the current list, deduplicated. Stored
 * picks can outlive an edited invoice or a transferred product.
 */
export const reconcilePickedKeys = (
  stored: string[],
  items: PickListItem[],
): string[] => {
  const valid = new Set(items.map((item) => item.key));
  return [...new Set(stored)].filter((key) => valid.has(key));
};

export const pickProgress = (
  items: PickListItem[],
  picked: string[],
): { picked: number; total: number } => {
  const pickedSet = new Set(picked);
  return {
    picked: items.filter((item) => pickedSet.has(item.key)).length,
    total: items.length,
  };
};

/**
 * Barcode scanners type the code and press Enter, so an exact SKU match is
 * treated as a scan. Returns undefined when the query is not a SKU.
 */
export const matchPickScan = (
  query: string,
  items: PickListItem[],
): PickListItem | undefined => {
  const needle = query.trim().toLowerCase();
  if (!needle) return undefined;
  return items.find(
    (item) => Boolean(item.sku) && item.sku?.trim().toLowerCase() === needle,
  );
};

export const filterPickItems = (
  query: string,
  items: PickListItem[],
): PickListItem[] => {
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items.filter((item) =>
    [item.name, item.sku ?? "", item.variantKey ?? "", item.binLocation ?? ""]
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );
};

export const loadPickedKeys = (storageKey: string): string[] => {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
};

export const savePickedKeys = (storageKey: string, keys: string[]): void => {
  if (typeof window === "undefined") return;
  try {
    if (keys.length === 0) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(keys));
    }
  } catch {
    // Private browsing or full storage: picking still works for this visit.
  }
};

/** Drops every saved pick list (sign-out or account switch on a device). */
export const clearPickLists = (): void => {
  if (typeof window === "undefined") return;
  try {
    const keys = Object.keys(window.localStorage).filter((key) =>
      key.startsWith(STORAGE_PREFIX),
    );
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // Storage may be unavailable; nothing to clear then.
  }
};
