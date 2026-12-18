import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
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
} from "@/features/purchase-orders/api";
import {
  buildPurchaseOrderShareMessage,
  buildReceiptLines,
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
  const sessionQuery = useQuery(getSessionQuery());
  const role = sessionQuery.data?.tenantRole;
  const canManage = role === "owner" || role === "manager";

  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiptInputs, setReceiptInputs] = useState<Record<number, string>>(
    {},
  );
  const [receiptNote, setReceiptNote] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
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
    setReceiveOpen(true);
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

  const canReceive =
    order.status === "ordered" || order.status === "partially_received";
  const canCancel = order.status === "draft" || order.status === "ordered";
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
          {canCancel && canManage && (
            <Button
              className="h-11 rounded-full text-status-out"
              onClick={() => {
                setCancelReason("");
                setCancelOpen(true);
              }}
              type="button"
              variant="outline"
            >
              <XCircle aria-hidden="true" />
              Cancel order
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
          hint={`${order.progress.received} of ${order.progress.ordered} units received`}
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
              <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-border-soft pt-3 text-caption">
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
                  <dt className="text-ink-500">Remaining</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-mainBlack">
                    {item.remainingQuantity}
                  </dd>
                </div>
              </dl>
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
        description="No stock has moved on this order. Cancelling closes it and it cannot be reopened."
        isOpen={cancelOpen}
        setIsOpen={setCancelOpen}
        title={`Cancel ${order.reference}?`}
      >
        <div className="space-y-4">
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
              onClick={() =>
                cancelMutation.mutate(
                  {
                    purchaseOrderId: order._id,
                    data: cancelReason.trim()
                      ? { reason: cancelReason.trim() }
                      : {},
                  },
                  {
                    onSuccess: (response) => {
                      toast.success(response.message);
                      setCancelOpen(false);
                    },
                    onError: (error) => toast.error(error.message),
                  },
                )
              }
              type="button"
            >
              {cancelMutation.isPending ? "Cancelling…" : "Cancel order"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
