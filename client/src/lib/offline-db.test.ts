import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearOfflineDeviceData,
  ensureOfflineUser,
  estimateQueuedInvoiceTotalKobo,
  getCachedCatalogue,
  listQueuedInvoices,
  markQueuedInvoiceNeedsAttention,
  queueInvoice,
  removeQueuedInvoice,
  saveCachedCatalogue,
  updateQueuedInvoiceQuantities,
  type CachedCatalogue,
  type QueueInvoiceInput,
} from "./offline-db";
import { listQueuedPayments, queuePayment } from "./offline-payments";

const ACTIVE_USER_KEY = "ownashop.offline.user";
const PAYMENTS_KEY = "ownashop.pending-payments.v1";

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

const catalogue = (userId: string): CachedCatalogue => ({
  userId,
  customers: [],
  stores: [],
  products: [],
  updatedAt: new Date().toISOString(),
});

const queuedInvoice = (
  overrides: Partial<QueueInvoiceInput> = {},
): QueueInvoiceInput => ({
  key: overrides.key ?? "invoice-key-1",
  payload: {
    customerId: "customer-1",
    storeId: "store-1",
    items: [{ productId: "product-1", quantity: 2 }],
    carryPreviousBalance: false,
    idempotencyKey: overrides.key ?? "invoice-key-1",
  },
  customerName: "Ada Buyer",
  storeName: "Main Shop",
  lines: [
    {
      productId: "product-1",
      name: "Rice",
      quantity: 2,
      unitPriceKobo: 50_000,
    },
  ],
  discountKobo: 10_000,
  carriedBalanceKobo: 5_000,
  ...overrides,
});

describe("offline device storage", () => {
  let storage: MemoryStorage;
  let dispatchEvent: ReturnType<typeof vi.fn>;
  let addEventListener: ReturnType<typeof vi.fn>;
  let removeEventListener: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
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
    await clearOfflineDeviceData();
    dispatchEvent.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("caches the catalogue per user and ignores missing records", async () => {
    await saveCachedCatalogue(catalogue("user-a"));
    const saved = await getCachedCatalogue("user-a");
    expect(saved?.userId).toBe("user-a");
    expect(saved?.updatedAt).toBeTruthy();
    expect(await getCachedCatalogue("user-b")).toBeNull();
    expect(await getCachedCatalogue("")).toBeNull();
  });

  it("ignores a cached catalogue saved under a different location scope", async () => {
    await saveCachedCatalogue({ ...catalogue("user-a"), scopeKey: "store-1" });
    expect((await getCachedCatalogue("user-a", "store-1"))?.scopeKey).toBe(
      "store-1",
    );
    expect(await getCachedCatalogue("user-a", "store-1,store-2")).toBeNull();
  });

  it("queues an invoice once per key, lists it, and estimates totals", async () => {
    expect(await queueInvoice({ ...queuedInvoice(), userId: "user-a" })).toBe(
      true,
    );
    expect(await queueInvoice({ ...queuedInvoice(), userId: "user-a" })).toBe(
      true,
    );
    expect(
      await queueInvoice({
        ...queuedInvoice({ key: "invoice-key-2" }),
        userId: "user-a",
      }),
    ).toBe(true);

    const items = await listQueuedInvoices("user-a");
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      key: "invoice-key-1",
      status: "pending",
      attempts: 0,
      customerName: "Ada Buyer",
    });
    expect(items[1].key).toBe("invoice-key-2");
    expect(await listQueuedInvoices("user-b")).toEqual([]);
    // 2 x 50,000 - 10,000 discount + 5,000 carried balance.
    expect(estimateQueuedInvoiceTotalKobo(items[0])).toBe(95_000);
  });

  it("marks a failed sync and requeues it with adjusted quantities", async () => {
    await queueInvoice({ ...queuedInvoice(), userId: "user-a" });
    await markQueuedInvoiceNeedsAttention(
      "invoice-key-1",
      "Only 1 unit(s) of Rice are available at this location.",
      400,
    );

    const [flagged] = await listQueuedInvoices("user-a");
    expect(flagged).toMatchObject({
      status: "needs_attention",
      attempts: 1,
      lastError: "Only 1 unit(s) of Rice are available at this location.",
      lastErrorStatus: 400,
    });

    expect(
      await updateQueuedInvoiceQuantities("invoice-key-1", [1]),
    ).toBe(true);
    const [updated] = await listQueuedInvoices("user-a");
    expect(updated.status).toBe("pending");
    expect(updated.attempts).toBe(0);
    expect(updated.lastError).toBeUndefined();
    expect(updated.lastErrorStatus).toBeUndefined();
    expect(updated.lines[0].quantity).toBe(1);
    expect(updated.payload.items[0].quantity).toBe(1);
    expect(estimateQueuedInvoiceTotalKobo(updated)).toBe(45_000);

    expect(
      await updateQueuedInvoiceQuantities("invoice-key-1", [0]),
    ).toBe(false);
    expect(
      await updateQueuedInvoiceQuantities("invoice-key-1", [1.5]),
    ).toBe(false);
    expect(
      await updateQueuedInvoiceQuantities("invoice-key-1", [1, 2]),
    ).toBe(false);
    expect(
      await updateQueuedInvoiceQuantities("missing", [1]),
    ).toBe(false);
  });

  it("removes a queued invoice", async () => {
    await queueInvoice({ ...queuedInvoice(), userId: "user-a" });
    expect(await removeQueuedInvoice("invoice-key-1")).toBe(true);
    expect(await removeQueuedInvoice("invoice-key-1")).toBe(false);
    expect(await listQueuedInvoices("user-a")).toEqual([]);
  });

  it("clears catalogue, outbox, pending payments and the active user marker", async () => {
    await saveCachedCatalogue(catalogue("user-a"));
    await queueInvoice({ ...queuedInvoice(), userId: "user-a" });
    queuePayment({
      key: "payment-1",
      userId: "user-a",
      invoiceId: "invoice-1",
      amountKobo: 10_000,
      method: "cash",
    });
    storage.setItem(ACTIVE_USER_KEY, "user-a");

    await clearOfflineDeviceData();

    expect(await getCachedCatalogue("user-a")).toBeNull();
    expect(await listQueuedInvoices("user-a")).toEqual([]);
    expect(listQueuedPayments()).toEqual([]);
    expect(storage.getItem(PAYMENTS_KEY)).toBeNull();
    expect(storage.getItem(ACTIVE_USER_KEY)).toBeNull();
  });

  it("clears the previous user's data when another user signs in", async () => {
    await ensureOfflineUser("user-a");
    await saveCachedCatalogue(catalogue("user-a"));
    await queueInvoice({ ...queuedInvoice(), userId: "user-a" });

    // Same user keeps their pending work.
    await ensureOfflineUser("user-a");
    expect(await listQueuedInvoices("user-a")).toHaveLength(1);

    await ensureOfflineUser("user-b");
    expect(storage.getItem(ACTIVE_USER_KEY)).toBe("user-b");
    expect(await getCachedCatalogue("user-a")).toBeNull();
    expect(await listQueuedInvoices("user-a")).toEqual([]);
    expect(await listQueuedInvoices("user-b")).toEqual([]);
  });
});
