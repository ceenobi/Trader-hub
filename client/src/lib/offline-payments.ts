/**
 * Payments recorded while the phone is offline, kept on the device until the
 * server confirms them.
 *
 * Each entry carries a client-generated `key` that is also sent as the
 * server's idempotency key, so sending the same payment twice - because the
 * connection dropped after the server saved it - cannot charge a customer
 * twice.
 *
 * localStorage, not IndexedDB: the records are tiny, the API is synchronous and
 * survives a reload, and there is no binary data. Scoped by `userId` so a
 * shared phone does not try to send one trader's saved payment under another
 * trader's session.
 */

export type QueuedPayment = {
  key: string;
  userId: string;
  invoiceId: string;
  amountKobo: number;
  method: "cash" | "manual";
  note?: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
};

const STORAGE_KEY = "ownashop.pending-payments.v1";
const CHANGED_EVENT = "ownashop:pending-payments-changed";

export const listQueuedPayments = (): QueuedPayment[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as QueuedPayment[]) : [];
  } catch {
    // Corrupt or unavailable storage must not break the invoice page.
    return [];
  }
};

const save = (items: QueuedPayment[]): void => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  window.dispatchEvent(new Event(CHANGED_EVENT));
};

export const queuePayment = (
  item: Omit<QueuedPayment, "createdAt" | "attempts">,
): void => {
  const items = listQueuedPayments();
  // The same key is never queued twice.
  if (items.some((entry) => entry.key === item.key)) return;
  save([...items, { ...item, createdAt: new Date().toISOString(), attempts: 0 }]);
};

export const removeQueuedPayment = (key: string): void => {
  save(listQueuedPayments().filter((entry) => entry.key !== key));
};

/** Drops every saved payment on this device (used on sign-out/account switch). */
export const clearQueuedPayments = (): void => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be unavailable; nothing to clear.
  }
  try {
    window.dispatchEvent(new Event(CHANGED_EVENT));
  } catch {
    // No window (or blocked) - the in-memory state will refresh on next load.
  }
};

export const markQueuedPaymentFailed = (key: string, message: string): void => {
  save(
    listQueuedPayments().map((entry) =>
      entry.key === key
        ? { ...entry, attempts: entry.attempts + 1, lastError: message }
        : entry,
    ),
  );
};

export const subscribeToQueuedPayments = (
  listener: () => void,
): (() => void) => {
  window.addEventListener(CHANGED_EVENT, listener);
  // Fires when another tab changes the queue.
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
};
