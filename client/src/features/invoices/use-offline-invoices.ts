import { useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/lib/api";
import {
  ensureOfflineUser,
  estimateQueuedInvoiceTotalKobo,
  getCachedCatalogue,
  listQueuedInvoices,
  markQueuedInvoiceNeedsAttention,
  OFFLINE_SYNC_EVENT,
  queueInvoice,
  removeQueuedInvoice,
  saveCachedCatalogue,
  subscribeToOutbox,
  type CachedCatalogue,
  type QueueInvoiceInput,
  type QueuedInvoice,
} from "@/lib/offline-db";
import { getSessionQuery } from "@/middlewares/auth";
import { getCustomersQuery } from "@/features/customers/api";
import { getProductsQuery } from "@/features/products/api";
import { getStoresQuery } from "@/features/stores/api";
import { createInvoice } from "./api";
import { useOnlineStatus } from "./use-offline-payments";

const useLiveCatalogue = (enabled: boolean) => {
  const customersQuery = useQuery({
    ...getCustomersQuery({ limit: 100 }),
    enabled,
  });
  const storesQuery = useQuery({ ...getStoresQuery(), enabled });
  const productsQuery = useQuery({
    ...getProductsQuery({ limit: 100 }),
    enabled,
  });
  return {
    customersQuery,
    storesQuery,
    productsQuery,
    liveCustomers: customersQuery.data?.body.items,
    liveStores: storesQuery.data?.body,
    liveProducts: productsQuery.data?.body.items,
  };
};

const catalogueScopeKey = (
  storeIds: string[] | null | undefined,
): string => {
  if (storeIds === null || storeIds === undefined) return "all";
  return [...storeIds].sort().join(",") || "none";
};

const useCachedCatalogue = (userId: string | undefined, scopeKey: string) =>
  useQuery({
    queryKey: ["offline-catalogue", userId, scopeKey],
    queryFn: async () => {
      if (!userId) return null;
      await ensureOfflineUser(userId);
      return getCachedCatalogue(userId, scopeKey);
    },
    enabled: Boolean(userId),
    staleTime: Infinity,
    // Reads device storage, not the network: it must run while offline.
    networkMode: "always",
  });

const catalogueRecord = (
  userId: string,
  scopeKey: string,
  live: {
    liveCustomers: CachedCatalogue["customers"] | undefined;
    liveStores: CachedCatalogue["stores"] | undefined;
    liveProducts: CachedCatalogue["products"] | undefined;
  },
): CachedCatalogue | null => {
  if (!live.liveCustomers || !live.liveStores || !live.liveProducts) {
    return null;
  }
  return {
    userId,
    scopeKey,
    customers: live.liveCustomers,
    stores: live.liveStores,
    products: live.liveProducts,
    updatedAt: new Date().toISOString(),
  };
};

/**
 * Warms the offline catalogue from the dashboard so a trader who was online
 * earlier can still build an invoice after losing connection.
 */
export const useWarmOfflineCatalogue = (): void => {
  const { data: session } = useQuery(getSessionQuery());
  const userId = session?._id;
  const scopeKey = catalogueScopeKey(session?.storeIds);
  const isOnline = useOnlineStatus();
  const live = useLiveCatalogue(isOnline && Boolean(userId));
  const {
    liveCustomers,
    liveStores,
    liveProducts,
  } = live;

  useEffect(() => {
    if (userId) void ensureOfflineUser(userId);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const record = catalogueRecord(userId, scopeKey, {
      liveCustomers,
      liveStores,
      liveProducts,
    });
    if (record) void saveCachedCatalogue(record);
  }, [userId, scopeKey, liveCustomers, liveStores, liveProducts]);
};

/**
 * Live customers/locations/products with a fallback to the last copy saved
 * on this device when the network is unavailable.
 */
export const useOfflineCatalogue = () => {
  const { data: session } = useQuery(getSessionQuery());
  const userId = session?._id;
  const scopeKey = catalogueScopeKey(session?.storeIds);
  const isOnline = useOnlineStatus();
  const live = useLiveCatalogue(isOnline && Boolean(userId));
  const cachedQuery = useCachedCatalogue(userId, scopeKey);
  const cached = cachedQuery.data ?? null;
  const { liveCustomers, liveStores, liveProducts } = live;

  useEffect(() => {
    if (!userId) return;
    const record = catalogueRecord(userId, scopeKey, {
      liveCustomers,
      liveStores,
      liveProducts,
    });
    if (!record) return;
    void saveCachedCatalogue(record);
  }, [userId, scopeKey, liveCustomers, liveStores, liveProducts]);

  const hasLive = Boolean(liveCustomers && liveStores && liveProducts);
  const customers = liveCustomers ?? cached?.customers ?? [];
  const stores = liveStores ?? cached?.stores ?? [];
  const products = liveProducts ?? cached?.products ?? [];
  const queriesPending =
    live.customersQuery.isPending ||
    live.storesQuery.isPending ||
    live.productsQuery.isPending;
  const queriesFailed =
    live.customersQuery.isError ||
    live.storesQuery.isError ||
    live.productsQuery.isError;
  const cacheLoaded = !cachedQuery.isPending;
  const isPending =
    Boolean(userId) &&
    !hasLive &&
    (!cacheLoaded || (isOnline && queriesPending));
  const isError =
    Boolean(userId) &&
    !hasLive &&
    cacheLoaded &&
    !cached &&
    (!isOnline || queriesFailed);

  return {
    customers,
    stores,
    products,
    isPending,
    isError,
    isOnline,
    isUsingCached: Boolean(cached) && !hasLive && cacheLoaded,
    cachedAt: cached?.updatedAt ?? null,
  };
};

/** Saves an invoice on this device; the sync hook sends it later. */
export const useQueueInvoice = (): ((
  input: QueueInvoiceInput,
) => Promise<boolean>) => {
  const { data: session } = useQuery(getSessionQuery());
  const userId = session?._id;
  const queryClient = useQueryClient();

  return useCallback(
    async (input) => {
      if (!userId) return false;
      await ensureOfflineUser(userId);
      const queued = await queueInvoice({ ...input, userId });
      if (queued) {
        // The invoices page may already be cached and unmounted while the
        // trader is on the form; mark its outbox stale so navigating back
        // shows the saved invoice straight away.
        void queryClient.invalidateQueries({
          queryKey: ["offline-outbox", userId],
        });
      }
      return queued;
    },
    [userId, queryClient],
  );
};

/** Invoices saved on this device for the signed-in user. */
export const usePendingInvoices = (): QueuedInvoice[] => {
  const { data: session } = useQuery(getSessionQuery());
  const userId = session?._id;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["offline-outbox", userId],
    queryFn: async () => {
      if (!userId) return [];
      await ensureOfflineUser(userId);
      return listQueuedInvoices(userId);
    },
    enabled: Boolean(userId),
    // Device storage can change while this list is unmounted (for example
    // saving an invoice from the form); always read the current device queue,
    // even with no connection.
    staleTime: 0,
    networkMode: "always",
  });

  useEffect(() => {
    if (!userId) return;
    const refresh = () => {
      void queryClient.invalidateQueries({
        queryKey: ["offline-outbox", userId],
      });
    };
    return subscribeToOutbox(refresh);
  }, [userId, queryClient]);

  return userId ? (query.data ?? []) : [];
};

/**
 * Replays saved invoices when the dashboard mounts, when the connection comes
 * back, and when the trader retries from the invoices page. Network, auth and
 * server failures leave the invoice pending; 4xx answers (stock shortfall,
 * credit limit, validation, subscription) mark it needs attention so the
 * trader can adjust quantities and retry.
 */
export const useSyncPendingInvoices = (): void => {
  const { data: session } = useQuery(getSessionQuery());
  const userId = session?._id;
  const queryClient = useQueryClient();
  const running = useRef(false);

  const sync = useCallback(async () => {
    if (!userId || !navigator.onLine || running.current) return;
    running.current = true;
    let sent = 0;
    let flagged = 0;
    try {
      await ensureOfflineUser(userId);
      const queued = (await listQueuedInvoices(userId)).filter(
        (item) => item.status === "pending",
      );
      for (const item of queued) {
        try {
          await createInvoice(item.payload);
          await removeQueuedInvoice(item.key);
          sent += 1;
        } catch (error) {
          if (!(error instanceof ApiError)) break;
          if (
            error.status === 0 ||
            error.status === 401 ||
            error.status === 408 ||
            error.status === 429 ||
            error.status >= 500
          ) {
            break;
          }
          await markQueuedInvoiceNeedsAttention(
            item.key,
            error.message,
            error.status,
          );
          flagged += 1;
          // A lapsed subscription or lost role applies to every queued
          // invoice; stop after the first so the rest stay pending.
          if (error.status === 403) break;
        }
      }
    } finally {
      running.current = false;
    }

    if (sent > 0) {
      void queryClient.invalidateQueries({ queryKey: ["invoices"] });
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["location-activity"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      toast.success(
        sent === 1 ? "1 saved invoice sent." : `${sent} saved invoices sent.`,
      );
    }
    if (flagged > 0) {
      toast.error(
        flagged === 1
          ? "1 saved invoice needs attention. Open Invoices to adjust it."
          : `${flagged} saved invoices need attention. Open Invoices to adjust them.`,
      );
    }
  }, [userId, queryClient]);

  useEffect(() => {
    if (!userId) return;
    void ensureOfflineUser(userId).then(() => sync());
    const onOnline = () => void sync();
    const onRequest = () => void sync();
    window.addEventListener("online", onOnline);
    window.addEventListener(OFFLINE_SYNC_EVENT, onRequest);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener(OFFLINE_SYNC_EVENT, onRequest);
    };
  }, [userId, sync]);
};

export { estimateQueuedInvoiceTotalKobo };
