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
}) => boolean) => {
  const { data: session } = useQuery(getSessionQuery());
  const userId = session?._id;

  return useCallback(
    (payment) => {
      // Without a resolved session the entry could never be shown or sent.
      if (!userId) return false;
      queuePayment({
        key: crypto.randomUUID(),
        userId,
        ...payment,
      });
      return true;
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
          if (!(error instanceof ApiError)) break;
          // Network, auth and transient server failures leave the payment
          // queued to retry; 4xx answers (e.g. the invoice was voided) mark
          // it failed so the trader can retry or discard it explicitly.
          if (
            error.status === 0 ||
            error.status === 401 ||
            error.status === 408 ||
            error.status === 429 ||
            error.status >= 500
          ) {
            break;
          }
          markQueuedPaymentFailed(
            item.key,
            error.message || "Could not send",
          );
          // A lapsed subscription applies to every queued payment; stop after
          // the first so the rest stay pending.
          if (error.status === 403) break;
        }
      }
    } finally {
      running.current = false;
    }

    if (sent > 0) {
      void queryClient.invalidateQueries({ queryKey: ["invoices"] });
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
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
