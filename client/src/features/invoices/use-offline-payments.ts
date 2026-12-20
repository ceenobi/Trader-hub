import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/lib/api";
import { OFFLINE_SYNC_EVENT } from "@/lib/offline-db";
import {
  listQueuedPayments,
  markQueuedPaymentFailed,
  queuePayment,
  removeQueuedPayment,
  subscribeToQueuedPayments,
  type QueuedPayment,
} from "@/lib/offline-payments";
import { getSessionQuery } from "@/middlewares/auth";
import { recordInvoicePayment } from "./api";

/** Whether the browser has a connection, reacting to online/offline changes. */
export const useOnlineStatus = (): boolean => {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  return online;
};

/** Payments saved on this device for the signed-in user. */
export const usePendingPayments = (): QueuedPayment[] => {
  const { data: session } = useQuery(getSessionQuery());
  const userId = session?._id;
  const [items, setItems] = useState<QueuedPayment[]>(() =>
    listQueuedPayments(),
  );

  useEffect(() => {
    const update = () => setItems(listQueuedPayments());
    update();
    return subscribeToQueuedPayments(update);
  }, []);

  return userId ? items.filter((item) => item.userId === userId) : [];
};

/** Saves a payment on the device; the sync hook sends it later. */
export const useSavePaymentOffline = (): ((payment: {
  invoiceId: string;
  amountKobo: number;
  method: "cash" | "manual";
  note?: string;
}) => void) => {
  const { data: session } = useQuery(getSessionQuery());
  const userId = session?._id;

  return useCallback(
    (payment) => {
      queuePayment({
        key: crypto.randomUUID(),
        userId: userId ?? "",
        ...payment,
      });
    },
    [userId],
  );
};

/**
 * Replays saved payments when the dashboard mounts and whenever the connection
 * returns. Runs once at a time; a network failure stops the run so the rest of
 * the queue is not marked failed for being offline.
 */
export const useSyncPendingPayments = (): void => {
  const { data: session } = useQuery(getSessionQuery());
  const userId = session?._id;
  const queryClient = useQueryClient();
  const running = useRef(false);

  const sync = useCallback(async () => {
    if (!userId || !navigator.onLine || running.current) return;

    const queued = listQueuedPayments().filter(
      (item) => item.userId === userId,
    );
    if (queued.length === 0) return;

    running.current = true;
    let sent = 0;
    try {
      for (const item of queued) {
        try {
          await recordInvoicePayment({
            invoiceId: item.invoiceId,
            data: {
              amountKobo: item.amountKobo,
              method: item.method,
              ...(item.note && { note: item.note }),
              idempotencyKey: item.key,
            },
          });
          removeQueuedPayment(item.key);
          sent += 1;
        } catch (error) {
          if (error instanceof ApiError && error.status === 0) break;
          if (error instanceof ApiError && error.status === 401) break;
          markQueuedPaymentFailed(
            item.key,
            error instanceof Error ? error.message : "Could not send",
          );
        }
      }
    } finally {
      running.current = false;
    }

    if (sent > 0) {
      void queryClient.invalidateQueries({ queryKey: ["invoices"] });
      toast.success(
        sent === 1 ? "1 saved payment sent." : `${sent} saved payments sent.`,
      );
    }
  }, [userId, queryClient]);

  useEffect(() => {
    void sync();
    const onOnline = () => void sync();
    window.addEventListener("online", onOnline);
    window.addEventListener(OFFLINE_SYNC_EVENT, onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener(OFFLINE_SYNC_EVENT, onOnline);
    };
  }, [sync]);
};
