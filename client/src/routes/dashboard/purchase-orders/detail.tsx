import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  ImagePlus,
  Loader2,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
  Sparkles,
  Undo2,
  XCircle,
} from "lucide-react";
import { useParams } from "react-router";
import { toast } from "sonner";
import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Modal from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import StatBlock from "@/components/ui/stat-block";
import StatStrip from "@/components/ui/stat-strip";
import { Textarea } from "@/components/ui/textarea";
import {
  useCancelPurchaseOrder,
  useOrderPurchaseOrder,
  usePurchaseOrder,
  useReceivePurchaseOrder,
  useReturnPurchaseOrder,
} from "@/features/purchase-orders/api";
import { usePurchaseReceiptDraft } from "@/features/ai/api";
import {
  downscalePhoto,
  MAX_PHOTO_BYTES,
  PHOTO_TYPES,
} from "@/features/ai/downscale-photo";
import {
  buildCancellationLines,
  buildPurchaseOrderShareMessage,
  buildReceiptLines,
  buildReturnLines,
} from "@/lib/purchase-order";
import {
  PURCHASE_ORDER_STATUS_CLASSES,
  PURCHASE_ORDER_STATUS_LABELS,
} from "@/lib/status";
import { formatDate, formatKobo, toWhatsAppNumber } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type { PurchaseOrderDetail } from "@/types";

function PurchaseOrderSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading purchase order"
      className="container mx-auto space-y-5 px-4 pb-8"
      role="status"
    >
      <span className="sr-only">Loading purchase order…</span>
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-6 w-32" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <Skeleton className="h-28 rounded-2xl" key={item} />
        ))}
      </div>
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}

export default function PurchaseOrderDetailPage() {
  const { purchaseOrderId = "" } = useParams();
  const orderQuery = usePurchaseOrder(purchaseOrderId);
  const orderMutation = useOrderPurchaseOrder();
  const receiveMutation = useReceivePurchaseOrder();
  const cancelMutation = useCancelPurchaseOrder();
  const returnMutation = useReturnPurchaseOrder();
  const receiptDraft = usePurchaseReceiptDraft();
  const receiptPhotoInputRef = useRef<HTMLInputElement>(null);
  const sessionQuery = useQuery(getSessionQuery());
  const role = sessionQuery.data?.tenantRole;
  const canManage = role === "owner" || role === "manager";

  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiptInputs, setReceiptInputs] = useState<Record<number, string>>(
    {},
  );
  const [receiptNote, setReceiptNote] = useState("");
  const [receiptHint, setReceiptHint] = useState<string | null>(null);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnInputs, setReturnInputs] = useState<Record<number, string>>({});
  const [returnReason, setReturnReason] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelInputs, setCancelInputs] = useState<Record<number, string>>({});
  const [cancelReason, setCancelReason] = useState("");

  const order = orderQuery.data?.body.purchaseOrder;

  if (orderQuery.isPending) return <PurchaseOrderSkeleton />;

  if (orderQuery.isError || !order) {
    return (
      <div className="container mx-auto space-y-4 px-4 pb-8">
        <ButtonLink
          aria-label="Back to purchase orders"
          className="flex size-11 items-center justify-center rounded-full p-2"
          to="/dashboard/purchase-orders"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
        </ButtonLink>
        <p className="text-body text-destructive" role="alert">
          Could not load this purchase order.
        </p>
      </div>
    );
  }

  const openReceipt = (current: PurchaseOrderDetail) => {
    const defaults: Record<number, string> = {};
    current.items.forEach((item, index) => {
      if (item.remainingQuantity > 0) {
        defaults[index] = String(item.remainingQuantity);
      }
    });
    setReceiptInputs(defaults);
    setReceiptNote("");
    setReceiptHint(null);
    setReceiveOpen(true);
  };

  const readReceiptPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) {
      toast.error("Choose a JPEG, PNG, or WebP photo.");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      toast.error("The photo must be 8 MB or smaller.");
      return;
    }
    try {
      const photo = await downscalePhoto(file);
      receiptDraft.mutate(
        { purchaseOrderId: order._id, photo },
        {
          onSuccess: (response) => {
            const next: Record<number, string> = {};
            for (const line of response.body.lines) {
              next[line.index] = String(line.suggestedQuantity);
            }
            setReceiptInputs(next);
            setReceiptHint(
              response.body.unmatched.length > 0
                ? `Read ${response.body.lines.length} line(s). Not on this order: ${response.body.unmatched.join(", ")}.`
                : `Read ${response.body.lines.length} line(s) from the receipt. Check the quantities before recording.`,
            );
          },
          onError: (error) => toast.error(error.message),
        },
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not read this photo.",
      );
    }
  };

  const submitReceipt = () => {
    const result = buildReceiptLines(order.items, receiptInputs);
    if (!result.success) {
      toast.error(result.message);
      return;
    }
    receiveMutation.mutate(
      {
        purchaseOrderId: order._id,
        data: {
          items: result.items,
          ...(receiptNote.trim() && { note: receiptNote.trim() }),
        },
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          setReceiveOpen(false);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  const openReturn = () => {
    setReturnInputs({});
    setReturnReason("");
    setReturnOpen(true);
  };

  const submitReturn = () => {
    const result = buildReturnLines(order.items, returnInputs);
    if (!result.success) {
      toast.error(result.message);
      return;
    }
    returnMutation.mutate(
      {
        purchaseOrderId: order._id,
        data: {
          items: result.items,
          ...(returnReason.trim() && { reason: returnReason.trim() }),
        },
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          setReturnOpen(false);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  const openCancel = (current: PurchaseOrderDetail) => {
    setCancelReason("");
    if (
      current.status === "ordered" ||
      current.status === "partially_received"
    ) {
      const defaults: Record<number, string> = {};
      current.items.forEach((item, index) => {
        if (item.remainingQuantity > 0) {
          defaults[index] = String(item.remainingQuantity);
        }
      });
      setCancelInputs(defaults);
    } else {
      setCancelInputs({});
    }
    setCancelOpen(true);
  };

  const submitCancel = () => {
    if (order.status === "draft") {
      cancelMutation.mutate(
        {
          purchaseOrderId: order._id,
          data: cancelReason.trim() ? { reason: cancelReason.trim() } : {},
        },
        {
          onSuccess: (response) => {
            toast.success(response.message);
            setCancelOpen(false);
          },
          onError: (error) => toast.error(error.message),
        },
      );
      return;
    }
    const result = buildCancellationLines(order.items, cancelInputs);
    if (!result.success) {
      toast.error(result.message);
      return;
    }
    cancelMutation.mutate(
      {
        purchaseOrderId: order._id,
        data: {
          items: result.items,
          ...(cancelReason.trim() && { reason: cancelReason.trim() }),
        },
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          setCancelOpen(false);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  const canReceive =
    order.status === "ordered" || order.status === "partially_received";
  const canCancel =
    order.status === "draft" ||
    order.status === "ordered" ||
    order.status === "partially_received";
  const canReturn = order.items.some((item) => item.returnableQuantity > 0);
  const totalReturned = order.items.reduce(
    (total, item) => total + item.returnedQuantity,
    0,
  );
  const canMessageSupplier =
    order.status !== "received" && order.status !== "cancelled";
  const whatsappUrl = `https://wa.me/${toWhatsAppNumber(order.supplier.phone)}?text=${encodeURIComponent(buildPurchaseOrderShareMessage(order))}`;

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <ButtonLink
            aria-label="Back to purchase orders"
            className="flex size-11 shrink-0 items-center justify-center rounded-full p-2"
            to="/dashboard/purchase-orders"
            variant="outline"
          >
            <ArrowLeft aria-hidden="true" />
          </ButtonLink>
          <div className="min-w-0">
            <p className="text-caption font-medium text-ink-500">
              Purchase order
            </p>
            <h1 className="truncate font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
              {order.reference}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex shrink-0 rounded-full px-3 py-1.5 text-caption font-medium ${PURCHASE_ORDER_STATUS_CLASSES[order.status]}`}
          >
            {PURCHASE_ORDER_STATUS_LABELS[order.status]}
          </span>
          {order.status === "draft" && canManage && (
            <ActionBtn
              className="h-11 rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90"
              loading={orderMutation.isPending}
              onClick={() =>
                orderMutation.mutate(order._id, {
                  onSuccess: (response) => toast.success(response.message),
                  onError: (error) => toast.error(error.message),
                })
              }
              text={
                orderMutation.isPending ? "Marking…" : "Mark as ordered"
              }
              type="button"
            />
          )}
          {canReceive && (
            <Button
              className="h-11 rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90"
              onClick={() => openReceipt(order)}
              type="button"
            >
              <PackageCheck aria-hidden="true" />
              Receive stock
            </Button>
          )}
          {canReturn && canManage && (
            <Button
              className="h-11 rounded-full"
              onClick={openReturn}
              type="button"
              variant="outline"
            >
              <Undo2 aria-hidden="true" />
              Return to supplier
            </Button>
          )}
          {canCancel && canManage && (
            <Button
              className="h-11 rounded-full text-status-out"
              onClick={() => openCancel(order)}
              type="button"
              variant="outline"
            >
              <XCircle aria-hidden="true" />
              {order.status === "partially_received"
                ? "Cancel remaining"
                : "Cancel order"}
            </Button>
          )}
        </div>
      </header>

      <StatStrip columns={3} label="Purchase order overview">
        <StatBlock
          hint={`${order.items.length} ${
            order.items.length === 1 ? "line" : "lines"
          } · ${order.store.location}`}
          icon={ClipboardList}
          label="Order value"
          tone="brand"
          value={formatKobo(order.subtotalKobo)}
        />
        <StatBlock
          hint={`${order.progress.received} of ${order.progress.ordered} units received${
            totalReturned > 0 ? ` · ${totalReturned} returned` : ""
          }`}
          icon={PackageCheck}
          label="Received"
          tone={order.status === "received" ? "healthy" : "low"}
          value={`${order.progress.percent}%`}
        />
        <section
          aria-label="Supplier contact"
          className="rounded-2xl border border-border-soft bg-card p-5"
        >
          <p className="flex items-center gap-1.5 text-caption font-medium text-softGray">
            <Building2 aria-hidden="true" className="size-3.5" />
            Supplier
          </p>
          <p className="mt-2 truncate text-body-lg font-semibold text-mainBlack">
            {order.supplier.name}
          </p>
          <p className="mt-1 flex items-center gap-1.5 truncate text-micro text-ink-500">
            <Phone aria-hidden="true" className="size-3.5 shrink-0" />
            {order.supplier.phone}
          </p>
          {order.supplier.email && (
            <p className="mt-0.5 truncate text-micro text-ink-500">
              {order.supplier.email}
            </p>
          )}
          {canMessageSupplier && (
            <Button
              className="mt-3 h-11 w-full rounded-full px-3 text-caption"
              nativeButton={false}
              render={
                <a href={whatsappUrl} rel="noreferrer" target="_blank" />
              }
              variant="outline"
            >
              <MessageCircle aria-hidden="true" />
              Send order on WhatsApp
            </Button>
          )}
        </section>
      </StatStrip>

      <section className="rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-lg font-bold tracking-tight text-mainBlack">
            Items
          </h2>
          <p className="text-caption text-softGray">
            {order.progress.received}/{order.progress.ordered} units received
          </p>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-subtle">
          <div
            className={`h-full rounded-full ${
              order.status === "received"
                ? "bg-status-healthy"
                : "bg-primary"
            }`}
            style={{ width: `${order.progress.percent}%` }}
          />
        </div>

        <ul className="mt-5 space-y-3">
          {order.items.map((item, index) => (
            <li
              className="rounded-2xl border border-border-soft p-4"
              key={`${item.productId}:${item.variantKey ?? "default"}:${index}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-mainBlack">
                    {item.name}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-ink-500">
                    {item.sku && <span>SKU {item.sku}</span>}
                    {item.binLocation && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-surface-subtle px-2 py-0.5 text-micro font-medium text-mainBlack">
                        <MapPin aria-hidden="true" className="size-3" />
                        Shelf {item.binLocation}
                      </span>
                    )}
                  </p>
                </div>
                <span className="text-body font-semibold tabular-nums text-mainBlack">
                  {formatKobo(item.lineTotalKobo)}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-border-soft pt-3 text-caption sm:grid-cols-4">
                <div>
                  <dt className="text-ink-500">Ordered</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-mainBlack">
                    {item.quantity}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-500">Received</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-status-healthy">
                    {item.receivedQuantity}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-500">Returned</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-mainBlack">
                    {item.returnedQuantity}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-500">Remaining</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-mainBlack">
                    {item.remainingQuantity}
                  </dd>
                </div>
              </dl>
              {(item.cancelledQuantity > 0 || item.returnableQuantity > 0) && (
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-micro text-ink-500">
                  {item.cancelledQuantity > 0 && (
                    <span>{item.cancelledQuantity} cancelled</span>
                  )}
                  {item.returnableQuantity > 0 && (
                    <span>{item.returnableQuantity} available to return</span>
                  )}
                </p>
              )}
              <p className="mt-2 text-micro text-ink-500">
                {formatKobo(item.unitCostKobo)} per unit
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
        <h2 className="font-heading text-lg font-bold tracking-tight text-mainBlack">
          Details
        </h2>
        <dl className="mt-4 grid gap-4 text-body sm:grid-cols-2">
          <div className="flex items-start gap-2">
            <MapPin
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-softGray"
            />
            <div>
              <dt className="text-caption text-ink-500">Deliver to</dt>
              <dd className="mt-0.5 font-medium text-mainBlack">
                {order.store.location}{" "}
                <span className="text-micro capitalize text-softGray">
                  {order.store.shop}
                </span>
              </dd>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <CalendarDays
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-softGray"
            />
            <div>
              <dt className="text-caption text-ink-500">Expected</dt>
              <dd className="mt-0.5 font-medium text-mainBlack">
                {order.expectedAt ? formatDate(order.expectedAt) : "Not set"}
              </dd>
            </div>
          </div>
          <div>
            <dt className="text-caption text-ink-500">Created</dt>
            <dd className="mt-0.5 font-medium text-mainBlack">
              {formatDate(order.createdAt)}
            </dd>
          </div>
          {order.orderedAt && (
            <div>
              <dt className="text-caption text-ink-500">Marked ordered</dt>
              <dd className="mt-0.5 font-medium text-mainBlack">
                {formatDate(order.orderedAt)}
              </dd>
            </div>
          )}
          {order.receivedAt && (
            <div>
              <dt className="text-caption text-ink-500">Fully received</dt>
              <dd className="mt-0.5 flex items-center gap-1.5 font-medium text-status-healthy">
                <CheckCircle2 aria-hidden="true" className="size-4" />
                {formatDate(order.receivedAt)}
              </dd>
            </div>
          )}
          {order.cancelledAt && (
            <div>
              <dt className="text-caption text-ink-500">Cancelled</dt>
              <dd className="mt-0.5 font-medium text-mainBlack">
                {formatDate(order.cancelledAt)}
              </dd>
            </div>
          )}
        </dl>
        {order.note && (
          <div className="mt-4 rounded-xl bg-surface-subtle px-3 py-2 text-caption text-mainBlack">
            <p className="text-micro font-medium text-ink-500">Note</p>
            <p className="mt-1 whitespace-pre-line">{order.note}</p>
          </div>
        )}
        {order.cancelReason && (
          <div className="mt-4 rounded-xl bg-status-out-bg px-3 py-2 text-caption text-status-out">
            <p className="text-micro font-medium">Cancellation reason</p>
            <p className="mt-1">{order.cancelReason}</p>
          </div>
        )}
      </section>

      <Modal
        description="Only the quantities that arrived now. You can record a partial delivery and receive the rest later."
        isOpen={receiveOpen}
        setIsOpen={setReceiveOpen}
        title={`Receive stock on ${order.reference}`}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              accept={PHOTO_TYPES.join(",")}
              capture="environment"
              className="sr-only"
              id="receive-receipt-photo"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void readReceiptPhoto(file);
              }}
              ref={receiptPhotoInputRef}
              type="file"
            />
            <Button
              className="h-11 rounded-full px-3 text-micro"
              disabled={receiptDraft.isPending}
              onClick={() => receiptPhotoInputRef.current?.click()}
              type="button"
              variant="outline"
            >
              {receiptDraft.isPending ? (
                <>
                  <Loader2 aria-hidden="true" className="animate-spin" />
                  Reading…
                </>
              ) : (
                <>
                  <ImagePlus aria-hidden="true" />
                  Read supplier receipt
                </>
              )}
            </Button>
            <span className="flex items-center gap-1 text-micro text-ink-500">
              <Sparkles aria-hidden="true" className="size-3.5" />
              Fills the quantities below; you still confirm. The photo is not
              stored.
            </span>
          </div>
          {receiptHint && (
            <p className="rounded-xl bg-surface-subtle px-3 py-2 text-micro text-ink-500">
              {receiptHint}
            </p>
          )}
          <ul className="space-y-3">
            {order.items.map((item, index) => {
              const remaining = item.remainingQuantity;
              return (
                <li
                  className="rounded-xl border border-border-soft p-3"
                  key={`${item.productId}:${item.variantKey ?? "default"}:${index}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-mainBlack">
                        {item.name}
                      </p>
                      <p className="text-micro text-ink-500">
                        {item.receivedQuantity} of {item.quantity} already
                        received · {remaining} remaining
                      </p>
                    </div>
                  </div>
                  {remaining > 0 ? (
                    <div className="mt-2">
                      <Label
                        className="mb-1 block text-micro"
                        htmlFor={`receive-qty-${index}`}
                      >
                        Quantity received now
                      </Label>
                      <Input
                        className="h-11 rounded-xl border-border-soft"
                        id={`receive-qty-${index}`}
                        inputMode="numeric"
                        max={remaining}
                        min={0}
                        onChange={(event) =>
                          setReceiptInputs((current) => ({
                            ...current,
                            [index]: event.currentTarget.value,
                          }))
                        }
                        type="number"
                        value={receiptInputs[index] ?? ""}
                      />
                    </div>
                  ) : (
                    <p className="mt-2 text-micro font-medium text-status-healthy">
                      Fully received
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <div>
            <Label className="mb-1.5 block" htmlFor="receive-note">
              Receipt note (optional)
            </Label>
            <Textarea
              className="rounded-xl border-border-soft"
              id="receive-note"
              onChange={(event) => setReceiptNote(event.currentTarget.value)}
              placeholder="e.g. 2 cartons damaged in transit"
              value={receiptNote}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              className="h-11 rounded-full"
              onClick={() => setReceiveOpen(false)}
              type="button"
              variant="outline"
            >
              Close
            </Button>
            <ActionBtn
              className="h-11 rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90"
              loading={receiveMutation.isPending}
              onClick={submitReceipt}
              text={receiveMutation.isPending ? "Recording…" : "Record receipt"}
              type="button"
            />
          </div>
        </div>
      </Modal>

      <Modal
        description="Stock is removed from the delivery location for the quantities you return. Only received units can be returned."
        isOpen={returnOpen}
        setIsOpen={setReturnOpen}
        title={`Return to supplier on ${order.reference}`}
      >
        <div className="space-y-4">
          <ul className="space-y-3">
            {order.items.map((item, index) => {
              const available = item.returnableQuantity;
              return (
                <li
                  className="rounded-xl border border-border-soft p-3"
                  key={`return-${item.productId}:${item.variantKey ?? "default"}:${index}`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-mainBlack">
                      {item.name}
                    </p>
                    <p className="text-micro text-ink-500">
                      {item.receivedQuantity} received ·{" "}
                      {item.returnedQuantity} already returned · {available}{" "}
                      available
                    </p>
                  </div>
                  {available > 0 ? (
                    <div className="mt-2">
                      <Label
                        className="mb-1 block text-micro"
                        htmlFor={`return-qty-${index}`}
                      >
                        Quantity to return
                      </Label>
                      <Input
                        className="h-11 rounded-xl border-border-soft"
                        id={`return-qty-${index}`}
                        inputMode="numeric"
                        max={available}
                        min={0}
                        onChange={(event) =>
                          setReturnInputs((current) => ({
                            ...current,
                            [index]: event.currentTarget.value,
                          }))
                        }
                        type="number"
                        value={returnInputs[index] ?? ""}
                      />
                    </div>
                  ) : (
                    <p className="mt-2 text-micro font-medium text-ink-500">
                      Nothing available to return
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <div>
            <Label className="mb-1.5 block" htmlFor="return-reason">
              Reason (optional)
            </Label>
            <Textarea
              className="rounded-xl border-border-soft"
              id="return-reason"
              onChange={(event) => setReturnReason(event.currentTarget.value)}
              placeholder="e.g. Damaged or wrong items"
              value={returnReason}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              className="h-11 rounded-full"
              onClick={() => setReturnOpen(false)}
              type="button"
              variant="outline"
            >
              Close
            </Button>
            <ActionBtn
              className="h-11 rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90"
              loading={returnMutation.isPending}
              onClick={submitReturn}
              text={returnMutation.isPending ? "Returning…" : "Return stock"}
              type="button"
            />
          </div>
        </div>
      </Modal>

      <Modal
        description={
          order.status === "draft"
            ? "No stock has moved on this order. Cancelling closes it and it cannot be reopened."
            : "No stock is removed. Received units stay in stock; only the quantities still expected are cancelled. Leave a line at zero to keep it open."
        }
        isOpen={cancelOpen}
        setIsOpen={setCancelOpen}
        title={
          order.status === "draft"
            ? `Cancel ${order.reference}?`
            : `Cancel remaining on ${order.reference}`
        }
      >
        <div className="space-y-4">
          {order.status !== "draft" && (
            <ul className="space-y-3">
              {order.items.map((item, index) => {
                const remaining = item.remainingQuantity;
                return (
                  <li
                    className="rounded-xl border border-border-soft p-3"
                    key={`cancel-${item.productId}:${item.variantKey ?? "default"}:${index}`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-mainBlack">
                        {item.name}
                      </p>
                      <p className="text-micro text-ink-500">
                        {item.receivedQuantity} received ·{" "}
                        {item.cancelledQuantity} cancelled · {remaining}{" "}
                        remaining
                      </p>
                    </div>
                    {remaining > 0 ? (
                      <div className="mt-2">
                        <Label
                          className="mb-1 block text-micro"
                          htmlFor={`cancel-qty-${index}`}
                        >
                          Quantity to cancel
                        </Label>
                        <Input
                          className="h-11 rounded-xl border-border-soft"
                          id={`cancel-qty-${index}`}
                          inputMode="numeric"
                          max={remaining}
                          min={0}
                          onChange={(event) =>
                            setCancelInputs((current) => ({
                              ...current,
                              [index]: event.currentTarget.value,
                            }))
                          }
                          type="number"
                          value={cancelInputs[index] ?? ""}
                        />
                      </div>
                    ) : (
                      <p className="mt-2 text-micro font-medium text-ink-500">
                        Nothing left to cancel
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <div>
            <Label className="mb-1.5 block" htmlFor="cancel-reason">
              Reason (optional)
            </Label>
            <Textarea
              className="rounded-xl border-border-soft"
              id="cancel-reason"
              onChange={(event) => setCancelReason(event.currentTarget.value)}
              placeholder="e.g. Supplier out of stock"
              value={cancelReason}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              className="h-11 rounded-full"
              onClick={() => setCancelOpen(false)}
              type="button"
              variant="outline"
            >
              Keep order
            </Button>
            <Button
              className="h-11 rounded-full bg-status-out text-white hover:bg-status-out/90 dark:text-lime-ink"
              disabled={cancelMutation.isPending}
              onClick={submitCancel}
              type="button"
            >
              {cancelMutation.isPending
                ? "Cancelling…"
                : order.status === "draft"
                  ? "Cancel order"
                  : "Cancel quantities"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
