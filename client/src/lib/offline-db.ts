/**
 * Device-side storage for offline sale capture.
 *
 * IndexedDB holds two things, both scoped by the signed-in user id:
 * - `catalogue`: the last customers, locations and products seen online, so a
 *   trader can build an invoice with no connection.
 * - `outbox`: invoices saved on the device that still need to reach the API.
 *
 * The database is cleared on sign-out, on account deletion, and whenever a
 * different user signs in on the same device. Nothing here replaces server
 * validation: stock, credit and subscription rules are checked again on sync.
 */

import type {
  CreateInvoiceRequest,
  CustomerSummary,
  ProductListItem,
  StoreSummary,
} from "@/types";
import { clearQueuedPayments } from "./offline-payments";

const DB_NAME = "ownashop-offline";
const DB_VERSION = 1;
const CATALOGUE_STORE = "catalogue";
const OUTBOX_STORE = "outbox";
const ACTIVE_USER_KEY = "ownashop.offline.user";

export const OFFLINE_OUTBOX_EVENT = "ownashop:offline-outbox-changed";
export const OFFLINE_SYNC_EVENT = "ownashop:offline-sync-requested";

export type CachedCatalogue = {
  userId: string;
  /** Location scope the catalogue was cached under; a change invalidates it. */
  scopeKey?: string;
  customers: CustomerSummary[];
  stores: StoreSummary[];
  products: ProductListItem[];
  updatedAt: string;
};

export type QueuedInvoiceLine = {
  productId: string;
  variantKey?: string;
  name: string;
  quantity: number;
  unitPriceKobo: number;
};

export type QueuedInvoiceStatus = "pending" | "needs_attention";

export type QueuedInvoice = {
  /** Client-generated key sent as the invoice idempotency key. */
  key: string;
  userId: string;
  createdAt: string;
  status: QueuedInvoiceStatus;
  attempts: number;
  lastError?: string;
  lastErrorStatus?: number;
  payload: CreateInvoiceRequest;
  customerName: string;
  storeName: string;
  lines: QueuedInvoiceLine[];
  discountKobo: number;
  carriedBalanceKobo: number;
};

export type QueueInvoiceInput = Omit<
  QueuedInvoice,
  "userId" | "createdAt" | "status" | "attempts"
>;

const isBrowser = () => typeof window !== "undefined";

const notifyOutboxChanged = (): void => {
  if (!isBrowser()) return;
  try {
    window.dispatchEvent(new Event(OFFLINE_OUTBOX_EVENT));
  } catch {
    // Event dispatch is best-effort; the UI refreshes on its next read.
  }
};

/** Asks the mounted sync hook to send the queue now (e.g. after "Save & retry"). */
export const requestOfflineSync = (): void => {
  if (!isBrowser()) return;
  window.dispatchEvent(new Event(OFFLINE_SYNC_EVENT));
};

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CATALOGUE_STORE)) {
        db.createObjectStore(CATALOGUE_STORE, { keyPath: "userId" });
      }
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        const store = db.createObjectStore(OUTBOX_STORE, {
          keyPath: "key",
        });
        store.createIndex("userId", "userId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not open offline storage"));
    request.onblocked = () =>
      reject(new Error("Offline storage is blocked by another tab"));
  });

const requestToPromise = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Offline storage request failed"));
  });

const withStore = async <T>(
  storeName: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => Promise<T>,
): Promise<T> => {
  const db = await openDb();
  try {
    const transaction = db.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    const result = await operation(store);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(
          transaction.error ?? new Error("Offline storage transaction failed"),
        );
      transaction.onabort = () =>
        reject(
          transaction.error ?? new Error("Offline storage transaction aborted"),
        );
    });
    return result;
  } finally {
    db.close();
  }
};

export const getCachedCatalogue = async (
  userId: string,
  scopeKey?: string,
): Promise<CachedCatalogue | null> => {
  if (!userId) return null;
  try {
    return await withStore(CATALOGUE_STORE, "readonly", async (store) => {
      const record = (await requestToPromise(
        store.get(userId),
      )) as CachedCatalogue | undefined;
      if (!record) return null;
      if (scopeKey && record.scopeKey && record.scopeKey !== scopeKey) {
        return null;
      }
      return record;
    });
  } catch {
    // Private mode, blocked storage or a missing browser API: no cache.
    return null;
  }
};

export const saveCachedCatalogue = async (
  record: CachedCatalogue,
): Promise<void> => {
  if (!record.userId) return;
  try {
    await withStore(CATALOGUE_STORE, "readwrite", async (store) => {
      await requestToPromise(store.put(record));
    });
  } catch {
    // Caching is best-effort and must never block the invoice form.
  }
};

export const listQueuedInvoices = async (
  userId: string,
): Promise<QueuedInvoice[]> => {
  if (!userId) return [];
  try {
    return await withStore(OUTBOX_STORE, "readonly", async (store) => {
      const index = store.index("userId");
      const rows = await requestToPromise(index.getAll(userId));
      return (rows as QueuedInvoice[]).sort((left, right) =>
        left.createdAt.localeCompare(right.createdAt),
      );
    });
  } catch {
    return [];
  }
};

/** Saves an invoice once per idempotency key; returns false if storage failed. */
export const queueInvoice = async (
  input: QueueInvoiceInput & { userId: string },
): Promise<boolean> => {
  if (!input.key || !input.userId) return false;
  const item: QueuedInvoice = {
    ...input,
    createdAt: new Date().toISOString(),
    status: "pending",
    attempts: 0,
  };
  try {
    await withStore(OUTBOX_STORE, "readwrite", async (store) => {
      const existing = await requestToPromise(store.get(input.key));
      if (existing) return;
      await requestToPromise(store.add(item));
    });
    notifyOutboxChanged();
    return true;
  } catch {
    return false;
  }
};

const patchQueuedInvoice = async (
  key: string,
  update: (item: QueuedInvoice) => QueuedInvoice | null,
): Promise<boolean> => {
  try {
    let changed = false;
    await withStore(OUTBOX_STORE, "readwrite", async (store) => {
      const existing = (await requestToPromise(
        store.get(key),
      )) as QueuedInvoice | undefined;
      if (!existing) return;
      const next = update(existing);
      if (!next) return;
      changed = true;
      await requestToPromise(store.put(next));
    });
    if (changed) notifyOutboxChanged();
    return changed;
  } catch {
    return false;
  }
};

export const markQueuedInvoiceNeedsAttention = async (
  key: string,
  message: string,
  status?: number,
): Promise<boolean> =>
  patchQueuedInvoice(key, (item) => ({
    ...item,
    status: "needs_attention",
    attempts: item.attempts + 1,
    lastError: message,
    ...(status !== undefined && { lastErrorStatus: status }),
  }));

/**
 * Applies adjusted quantities to a saved invoice, clears its error and marks
 * it pending so the sync hook picks it up again.
 */
export const updateQueuedInvoiceQuantities = async (
  key: string,
  quantities: number[],
): Promise<boolean> => {
  if (
    quantities.length === 0 ||
    quantities.some(
      (quantity) => !Number.isInteger(quantity) || quantity < 1,
    )
  ) {
    return false;
  }
  return patchQueuedInvoice(key, (item) => {
    if (quantities.length !== item.lines.length) return null;
    const lines = item.lines.map((line, index) => ({
      ...line,
      quantity: quantities[index],
    }));
    const payload: CreateInvoiceRequest = {
      ...item.payload,
      items: item.payload.items.map((entry, index) => ({
        ...entry,
        quantity: quantities[index] ?? entry.quantity,
      })),
    };
    return {
      ...item,
      status: "pending",
      attempts: 0,
      lastError: undefined,
      lastErrorStatus: undefined,
      lines,
      payload,
    };
  });
};

export const removeQueuedInvoice = async (key: string): Promise<boolean> => {
  try {
    let found = false;
    await withStore(OUTBOX_STORE, "readwrite", async (store) => {
      const existing = await requestToPromise(store.get(key));
      if (!existing) return;
      found = true;
      await requestToPromise(store.delete(key));
    });
    if (found) notifyOutboxChanged();
    return found;
  } catch {
    return false;
  }
};

export const estimateQueuedInvoiceTotalKobo = (
  item: Pick<QueuedInvoice, "lines" | "discountKobo" | "carriedBalanceKobo"> & {
    quantities?: number[];
  },
): number => {
  const subtotal = item.lines.reduce((total, line, index) => {
    const quantity = item.quantities?.[index] ?? line.quantity;
    return total + line.unitPriceKobo * quantity;
  }, 0);
  const discount = Math.min(Math.max(item.discountKobo, 0), subtotal);
  return subtotal - discount + Math.max(item.carriedBalanceKobo, 0);
};

export const subscribeToOutbox = (listener: () => void): (() => void) => {
  if (!isBrowser()) return () => {};
  window.addEventListener(OFFLINE_OUTBOX_EVENT, listener);
  return () => window.removeEventListener(OFFLINE_OUTBOX_EVENT, listener);
};

/**
 * Removes all offline data from this device: the cached catalogue, the outbox
 * and any saved cash/manual payments.
 */
export const clearOfflineDeviceData = async (): Promise<void> => {
  try {
    localStorage.removeItem(ACTIVE_USER_KEY);
  } catch {
    // Storage may be unavailable; the database clear below still runs.
  }
  clearQueuedPayments();
  try {
    await withStore(CATALOGUE_STORE, "readwrite", async (store) => {
      await requestToPromise(store.clear());
    });
  } catch {
    // Database may not exist yet or storage may be blocked.
  }
  try {
    await withStore(OUTBOX_STORE, "readwrite", async (store) => {
      await requestToPromise(store.clear());
    });
  } catch {
    // Database may not exist yet or storage may be blocked.
  }
  notifyOutboxChanged();
};

let ensureQueue: Promise<void> = Promise.resolve();

/**
 * Keeps the offline store to one signed-in account. If a different user signs
 * in on the same device, the previous user's catalogue and pending invoices
 * are cleared before anything new is saved.
 */
export const ensureOfflineUser = (userId: string): Promise<void> => {
  if (!userId) return Promise.resolve();
  const run = async () => {
    let previous: string | null = null;
    try {
      previous = localStorage.getItem(ACTIVE_USER_KEY);
    } catch {
      // Storage may be unavailable; treat as no previous user.
    }
    if (previous && previous !== userId) {
      await clearOfflineDeviceData();
    }
    try {
      localStorage.setItem(ACTIVE_USER_KEY, userId);
    } catch {
      // Without localStorage, per-user keys still keep records scoped.
    }
  };
  ensureQueue = ensureQueue.then(run, run);
  return ensureQueue;
};
