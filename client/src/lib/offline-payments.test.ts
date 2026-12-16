import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  listQueuedPayments,
  markQueuedPaymentFailed,
  queuePayment,
  removeQueuedPayment,
  subscribeToQueuedPayments,
  type QueuedPayment,
} from "./offline-payments";

const STORAGE_KEY = "ownashop.pending-payments.v1";
const CHANGED_EVENT = "ownashop:pending-payments-changed";

class MemoryStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

describe("offline payment queue", () => {
  let storage: MemoryStorage;
  let dispatchEvent: ReturnType<typeof vi.fn>;
  let addEventListener: ReturnType<typeof vi.fn>;
  let removeEventListener: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    storage = new MemoryStorage();
    dispatchEvent = vi.fn();
    addEventListener = vi.fn();
    removeEventListener = vi.fn();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", {
      dispatchEvent,
      addEventListener,
      removeEventListener,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns an empty list for missing or malformed storage", () => {
    expect(listQueuedPayments()).toEqual([]);
    storage.setItem(STORAGE_KEY, "{broken");
    expect(listQueuedPayments()).toEqual([]);
    storage.setItem(STORAGE_KEY, JSON.stringify({ not: "an array" }));
    expect(listQueuedPayments()).toEqual([]);
  });

  it("queues an entry once per key and announces the change", () => {
    const item = {
      key: "payment-key-1",
      userId: "user-1",
      invoiceId: "invoice-1",
      amountKobo: 50_000,
      method: "cash" as const,
    };
    queuePayment(item);
    queuePayment(item);
    queuePayment({ ...item, key: "payment-key-2", amountKobo: 20_000 });

    const queued = listQueuedPayments();
    expect(queued).toHaveLength(2);
    expect(queued[0]).toMatchObject({
      ...item,
      attempts: 0,
    });
    expect(typeof queued[0].createdAt).toBe("string");
    expect(dispatchEvent).toHaveBeenCalledTimes(2);
    expect(dispatchEvent.mock.calls[0][0]).toBeInstanceOf(Event);
    expect((dispatchEvent.mock.calls[0][0] as Event).type).toBe(CHANGED_EVENT);
  });

  it("records failed attempts and removes an entry", () => {
    queuePayment({
      key: "payment-key-1",
      userId: "user-1",
      invoiceId: "invoice-1",
      amountKobo: 50_000,
      method: "manual",
    });
    markQueuedPaymentFailed("payment-key-1", "Network down");
    markQueuedPaymentFailed("payment-key-1", "Still offline");
    markQueuedPaymentFailed("missing", "ignored");

    const [entry] = listQueuedPayments();
    expect(entry).toMatchObject({
      attempts: 2,
      lastError: "Still offline",
    });

    removeQueuedPayment("payment-key-1");
    expect(listQueuedPayments()).toEqual([]);
    removeQueuedPayment("missing");
    expect(listQueuedPayments()).toEqual([]);
  });

  it("subscribes to change and storage events and unsubscribes cleanly", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToQueuedPayments(listener);
    expect(addEventListener).toHaveBeenCalledWith(CHANGED_EVENT, listener);
    expect(addEventListener).toHaveBeenCalledWith("storage", listener);

    unsubscribe();
    expect(removeEventListener).toHaveBeenCalledWith(CHANGED_EVENT, listener);
    expect(removeEventListener).toHaveBeenCalledWith("storage", listener);
  });

  it("reports a malformed queue without crashing when storage is unavailable", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(listQueuedPayments()).toEqual([]);
    const empty: QueuedPayment[] = listQueuedPayments();
    expect(empty).toHaveLength(0);
  });
});
