import { useState } from "react";
import { CloudOff, RefreshCw, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Modal from "@/components/ui/modal";
import {
  estimateQueuedInvoiceTotalKobo,
  removeQueuedInvoice,
  requestOfflineSync,
  updateQueuedInvoiceQuantities,
  type QueuedInvoice,
} from "@/lib/offline-db";
import { formatDateTime, formatKobo } from "@/lib/utils";
import { useOnlineStatus } from "./use-offline-payments";
import { usePendingInvoices } from "./use-offline-invoices";

/**
 * Invoices captured without a connection, shown on the invoices page until
 * they sync. A server rejection (usually a stock shortfall) keeps the invoice
 * here with the reason and opens a resolve dialog to edit quantities.
 */
export default function PendingInvoices() {
  const items = usePendingInvoices();
  const isOnline = useOnlineStatus();
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // Derived from the live outbox so a synced or discarded invoice closes the
  // dialog without an extra state-sync effect.
  const editing = editingKey
    ? (items.find((item) => item.key === editingKey) ?? null)
    : null;

  if (items.length === 0) return null;

  const pendingCount = items.filter(
    (item) => item.status === "pending",
  ).length;
  const attentionCount = items.length - pendingCount;

  const closeModal = () => {
    setEditingKey(null);
    setConfirmDiscard(false);
  };

  const openResolve = (item: QueuedInvoice) => {
    setEditingKey(item.key);
    setQuantities(item.lines.map((line) => String(line.quantity)));
    setConfirmDiscard(false);
  };

  const previewTotal = editing
    ? estimateQueuedInvoiceTotalKobo({
        lines: editing.lines,
        discountKobo: editing.discountKobo,
        carriedBalanceKobo: editing.carriedBalanceKobo,
        quantities: quantities.map((value) => Math.max(0, Number(value) || 0)),
      })
    : 0;

  const saveAndRetry = async () => {
    if (!editing) return;
    const parsed = quantities.map((value) => Math.floor(Number(value)));
    if (parsed.some((quantity) => !Number.isFinite(quantity) || quantity < 1)) {
      toast.error("Enter a quantity of at least 1 for every item.");
      return;
    }
    setSaving(true);
    try {
      const updated = await updateQueuedInvoiceQuantities(
        editing.key,
        parsed,
      );
      if (!updated) {
        toast.error("Could not update this saved invoice. Try again.");
        return;
      }
      closeModal();
      toast.success(
        isOnline
          ? "Invoice updated. Sending it now."
          : "Invoice updated. It will send when you're back online.",
      );
      if (isOnline) requestOfflineSync();
    } finally {
      setSaving(false);
    }
  };

  const discard = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const removed = await removeQueuedInvoice(editing.key);
      if (!removed) {
        toast.error("Could not discard this saved invoice. Try again.");
        return;
      }
      closeModal();
      toast.success("Saved invoice discarded.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Saved on this phone"
      className="space-y-3 rounded-2xl border border-dashed border-border-soft bg-surface-subtle p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold text-mainBlack">
            <CloudOff aria-hidden="true" className="size-4 text-status-low" />
            Saved on this phone ({items.length})
          </h2>
          <p className="mt-1 text-caption text-softGray">
            {!isOnline
              ? "These invoices are saved on this device and will send when you're back online."
              : attentionCount > 0
                ? `${attentionCount} could not sync and ${pendingCount} waiting to send.`
                : "These invoices are sending automatically."}
          </p>
        </div>
        {isOnline && pendingCount > 0 && (
          <Button
            className="h-11 rounded-full px-3 text-micro"
            onClick={() => requestOfflineSync()}
            type="button"
            variant="outline"
          >
            <RefreshCw aria-hidden="true" />
            Sync now
          </Button>
        )}
      </div>

      <ul className="space-y-2">
        {items.map((item) => (
          <li
            className="flex flex-col gap-3 rounded-xl border border-border-soft bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
            key={item.key}
          >
            <div className="min-w-0">
              <p className="truncate text-body font-semibold text-mainBlack">
                {item.customerName} ·{" "}
                {formatKobo(estimateQueuedInvoiceTotalKobo(item))}
              </p>
              <p className="mt-0.5 truncate text-micro text-softGray">
                {item.storeName} ·{" "}
                {item.lines
                  .map((line) => `${line.quantity} × ${line.name}`)
                  .join(", ")}{" "}
                · saved {formatDateTime(item.createdAt)}
              </p>
              {item.status === "needs_attention" && item.lastError && (
                <p
                  className="mt-1 text-micro font-medium text-status-out"
                  role="alert"
                >
                  {item.lastError}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-1 text-micro font-medium ${
                  item.status === "needs_attention"
                    ? "bg-status-out-bg text-status-out"
                    : "bg-surface-subtle text-softGray"
                }`}
              >
                {item.status === "needs_attention"
                  ? "Needs attention"
                  : "Waiting to sync"}
              </span>
              <Button
                className="h-11 rounded-full px-3 text-micro"
                onClick={() => openResolve(item)}
                type="button"
                variant="outline"
              >
                {item.status === "needs_attention" ? "Resolve" : "Edit"}
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <Modal
        description={
          confirmDiscard
            ? "This removes the invoice saved on this phone. It has not been sent to the business and cannot be undone."
            : editing?.status === "needs_attention"
              ? "Adjust the quantities and try again, or discard this saved invoice."
              : "Change quantities or retry sending this saved invoice."
        }
        isOpen={Boolean(editing)}
        setIsOpen={(open) => {
          if (!open) closeModal();
        }}
        title={
          confirmDiscard
            ? "Discard saved invoice?"
            : editing?.status === "needs_attention"
              ? "Saved invoice needs attention"
              : "Saved invoice"
        }
      >
        {editing &&
          (confirmDiscard ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-border-soft bg-surface-subtle p-3">
                <p className="truncate text-body font-semibold text-mainBlack">
                  {editing.customerName}
                </p>
                <p className="mt-0.5 truncate text-micro text-softGray">
                  {editing.storeName} ·{" "}
                  {formatKobo(estimateQueuedInvoiceTotalKobo(editing))}
                </p>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  className="h-11 rounded-full"
                  disabled={saving}
                  onClick={() => setConfirmDiscard(false)}
                  type="button"
                  variant="outline"
                >
                  Keep invoice
                </Button>
                <Button
                  className="h-11 rounded-full bg-status-out px-5 text-white hover:bg-status-out/90 dark:text-lime-ink"
                  disabled={saving}
                  onClick={() => void discard()}
                  type="button"
                >
                  {saving ? "Discarding…" : "Discard invoice"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {editing.status === "needs_attention" && editing.lastError && (
                <Alert variant="destructive">
                  <TriangleAlert />
                  <AlertTitle>Could not sync</AlertTitle>
                  <AlertDescription>{editing.lastError}</AlertDescription>
                </Alert>
              )}
              <p className="text-body text-softGray">
                {editing.customerName} · {editing.storeName}
              </p>
              <div className="space-y-3">
                {editing.lines.map((line, index) => (
                  <div
                    className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-3"
                    key={`${line.productId}-${line.variantKey ?? "default"}-${index}`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-body font-medium text-mainBlack">
                        {line.name}
                      </p>
                      <p className="text-micro text-softGray">
                        {formatKobo(line.unitPriceKobo)} each
                      </p>
                    </div>
                    <label className="space-y-1 text-micro font-medium text-softGray">
                      Quantity
                      <Input
                        aria-label={`Quantity for ${line.name}`}
                        inputMode="numeric"
                        min={1}
                        onChange={(event) => {
                          const next = [...quantities];
                          next[index] = event.currentTarget.value;
                          setQuantities(next);
                        }}
                        type="number"
                        value={quantities[index] ?? ""}
                      />
                    </label>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-border-soft pt-3 text-body font-semibold text-mainBlack">
                <span>Estimated total</span>
                <span className="tabular-nums">{formatKobo(previewTotal)}</span>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  className="h-11 rounded-full text-status-out"
                  disabled={saving}
                  onClick={() => setConfirmDiscard(true)}
                  type="button"
                  variant="ghost"
                >
                  Discard invoice
                </Button>
                <Button
                  className="h-11 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
                  disabled={saving}
                  onClick={() => void saveAndRetry()}
                  type="button"
                >
                  {saving ? "Saving…" : "Save & retry"}
                </Button>
              </div>
            </div>
          ))}
      </Modal>
    </section>
  );
}
