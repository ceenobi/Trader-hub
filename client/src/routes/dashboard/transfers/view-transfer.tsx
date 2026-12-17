import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  Clock,
  MapPin,
  Package,
  Phone,
  Truck,
  User,
  XCircle,
} from "lucide-react";
import { useForm, useWatch, Controller } from "react-hook-form";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Modal from "@/components/ui/modal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  useCancelTransfer,
  useDispatchTransfer,
  useReceiveTransfer,
  useTransfer,
} from "@/features/transfers/api";
import PickList from "@/features/pick-list/pick-list";
import {
  TRANSFER_CARRIER_LABELS,
  TRANSFER_EVENT_LABELS,
  TRANSFER_STATUS_CLASSES,
  TRANSFER_STATUS_LABELS,
} from "@/lib/status";
import {
  formatDateTime,
  formatRelativeTime,
} from "@/lib/utils";
import {
  cancelTransferFormSchema,
  dispatchTransferFormSchema,
  receiveTransferFormSchema,
} from "@/lib/validations";
import type {
  StockTransferDetail,
  StockTransferEventType,
} from "@/types";

const CONTROL_CLASSES = "h-11 w-full rounded-xl border-border-soft bg-card";
const TEXTAREA_CLASSES = "min-h-20 rounded-xl border-border-soft bg-card";
const CONDITION_LABELS: Record<string, string> = {
  new: "New",
  damaged: "Damaged",
};

const isOverdue = (value?: string) =>
  Boolean(value && new Date(value).getTime() < Date.now());

const EVENT_ICONS: Record<StockTransferEventType, typeof Truck> = {
  requested: CircleDashed,
  dispatched: Truck,
  received: CheckCircle2,
  cancelled: XCircle,
};

const EVENT_TONES: Record<StockTransferEventType, string> = {
  requested: "bg-surface-subtle text-softGray",
  dispatched: "bg-status-low-bg text-status-low",
  received: "bg-status-healthy-bg text-status-healthy",
  cancelled: "bg-status-out-bg text-status-out",
};

function TransferStatusBadge({ transfer }: { transfer: StockTransferDetail }) {
  return (
    <span
      className={`inline-flex min-h-8 items-center rounded-full px-3 py-1 text-micro font-semibold ${TRANSFER_STATUS_CLASSES[transfer.status]}`}
    >
      {TRANSFER_STATUS_LABELS[transfer.status]}
    </span>
  );
}

function EtaBanner({ transfer }: { transfer: StockTransferDetail }) {
  if (transfer.status !== "in_transit" || !transfer.expectedArrivalAt) {
    return null;
  }
  const overdue = isOverdue(transfer.expectedArrivalAt);
  return (
    <div
      className={`flex items-start gap-3 rounded-2xl border p-4 ${
        overdue
          ? "border-status-out/25 bg-status-out-bg text-status-out"
          : "border-status-low/25 bg-amberLight text-status-low"
      }`}
      role="status"
    >
      <Clock aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0">
        <p className="text-body font-semibold">
          {overdue ? "Expected arrival has passed" : "Expected arrival"}
        </p>
        <p className="mt-0.5 text-body">
          {formatDateTime(transfer.expectedArrivalAt)} ·{" "}
          {formatRelativeTime(transfer.expectedArrivalAt)}
        </p>
      </div>
    </div>
  );
}

function SummaryCard({ transfer }: { transfer: StockTransferDetail }) {
  return (
    <section className="rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-body font-medium text-softGray">
            {transfer.reference}
          </p>
          <h1 className="mt-1 truncate text-xl font-semibold text-mainBlack lg:text-2xl">
            {transfer.productName}
            {transfer.variantKey && (
              <span className="text-softGray"> · {transfer.variantKey}</span>
            )}
          </h1>
        </div>
        <TransferStatusBadge transfer={transfer} />
      </div>

      <dl className="mt-5 grid gap-4 text-body sm:grid-cols-2">
        <div>
          <dt className="text-softGray">Quantity</dt>
          <dd className="mt-1 font-semibold text-mainBlack">
            {transfer.quantity} × {transfer.sellingUnit}
            <span className="ml-2 rounded-full bg-surface-subtle px-2 py-0.5 text-micro font-medium text-softGray">
              {CONDITION_LABELS[transfer.condition] ?? transfer.condition}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-softGray">Requested</dt>
          <dd className="mt-1 font-semibold text-mainBlack">
            {formatDateTime(transfer.createdAt)}
          </dd>
        </div>
      </dl>

      <div className="mt-5 flex flex-col gap-2 rounded-2xl bg-surface-subtle p-4 text-body sm:flex-row sm:items-center">
        <span className="flex min-w-0 items-center gap-2 font-medium text-mainBlack">
          <MapPin aria-hidden="true" className="size-4 shrink-0 text-softGray" />
          <span className="truncate">
            {transfer.fromStore.location}
            <span className="ml-1 text-micro capitalize text-softGray">
              {transfer.fromStore.shop}
            </span>
          </span>
        </span>
        <ArrowRight
          aria-hidden="true"
          className="size-4 shrink-0 rotate-90 text-softGray sm:rotate-0"
        />
        <span className="flex min-w-0 items-center gap-2 font-medium text-mainBlack">
          <MapPin aria-hidden="true" className="size-4 shrink-0 text-mainGreen" />
          <span className="truncate">
            {transfer.toStore.location}
            <span className="ml-1 text-micro capitalize text-softGray">
              {transfer.toStore.shop}
            </span>
          </span>
        </span>
      </div>
    </section>
  );
}

function DispatchSection({ transfer }: { transfer: StockTransferDetail }) {
  const dispatchTransfer = useDispatchTransfer();
  type DispatchInput = Parameters<typeof dispatchTransfer.mutate>[0]["data"];
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<DispatchInput>({
    resolver: zodResolver(dispatchTransferFormSchema),
    defaultValues: {
      expectedArrivalAt: "",
      carrier: "own_staff",
      courierName: "",
      courierPhone: "",
      trackingNumber: "",
      note: "",
    },
  });

  if (transfer.status !== "requested") return null;

  const onSubmit = (values: DispatchInput) => {
    dispatchTransfer.mutate(
      {
        transferId: transfer._id,
        data: {
          ...(values.expectedArrivalAt
            ? { expectedArrivalAt: new Date(values.expectedArrivalAt).toISOString() }
            : {}),
          ...(values.carrier ? { carrier: values.carrier } : {}),
          ...(values.courierName ? { courierName: values.courierName } : {}),
          ...(values.courierPhone ? { courierPhone: values.courierPhone } : {}),
          ...(values.trackingNumber
            ? { trackingNumber: values.trackingNumber }
            : {}),
          ...(values.note ? { note: values.note } : {}),
        },
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          reset();
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  return (
    <section className="rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
      <h2 className="font-semibold text-mainBlack">Start delivery</h2>
      <p className="mt-1 text-body text-softGray">
        Stock leaves {transfer.fromStore.location} once you start the delivery.
      </p>
      <form className="mt-5 space-y-4" noValidate onSubmit={handleSubmit(onSubmit)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1.5" htmlFor="dispatch-eta">
              Expected arrival (optional)
            </Label>
            <Input
              className={CONTROL_CLASSES}
              id="dispatch-eta"
              type="datetime-local"
              {...register("expectedArrivalAt")}
            />
          </div>
          <div>
            <Label className="mb-1.5" htmlFor="dispatch-carrier">
              Moved by
            </Label>
            <Controller
              control={control}
              name="carrier"
              render={({ field }) => (
                <Select
                  onValueChange={field.onChange}
                  value={field.value ?? "own_staff"}
                >
                  <SelectTrigger
                    className={CONTROL_CLASSES}
                    id="dispatch-carrier"
                  >
                    <SelectValue>
                      {field.value === "dispatch_rider"
                        ? "Dispatch rider"
                        : "Own staff"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="own_staff">Own staff</SelectItem>
                    <SelectItem value="dispatch_rider">
                      Dispatch rider
                    </SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1.5" htmlFor="dispatch-rider">
              Rider or driver name (optional)
            </Label>
            <Input
              className={CONTROL_CLASSES}
              id="dispatch-rider"
              placeholder="e.g. Musa"
              type="text"
              {...register("courierName")}
            />
          </div>
          <div>
            <Label className="mb-1.5" htmlFor="dispatch-phone">
              Phone number (optional)
            </Label>
            <Input
              className={CONTROL_CLASSES}
              id="dispatch-phone"
              placeholder="e.g. 0803 123 4567"
              type="tel"
              {...register("courierPhone")}
            />
          </div>
        </div>
        <div>
          <Label className="mb-1.5" htmlFor="dispatch-waybill">
            Waybill or tracking number (optional)
          </Label>
          <Input
            className={CONTROL_CLASSES}
            id="dispatch-waybill"
            type="text"
            {...register("trackingNumber")}
          />
        </div>
        <div>
          <Label className="mb-1.5" htmlFor="dispatch-note">
            Note (optional)
          </Label>
          <Textarea
            className={TEXTAREA_CLASSES}
            id="dispatch-note"
            placeholder="Anything the destination should know?"
            {...register("note")}
          />
          <FieldError className="mt-1" errors={[errors.note]} />
        </div>
        <ActionBtn
          className="h-11 w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto sm:px-6"
          loading={dispatchTransfer.isPending}
          text={
            <>
              <Truck aria-hidden="true" />
              {dispatchTransfer.isPending ? "Starting…" : "Start delivery"}
            </>
          }
          type="submit"
        />
      </form>
    </section>
  );
}

function ReceiveDialog({
  open,
  onOpenChange,
  transfer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transfer: StockTransferDetail;
}) {
  const receiveTransfer = useReceiveTransfer();
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(receiveTransferFormSchema),
    defaultValues: {
      receivedQuantity: transfer.quantity,
      damagedQuantity: 0,
      note: "",
    },
  });
  const [received, damaged] = useWatch({
    control,
    name: ["receivedQuantity", "damagedQuantity"],
  });
  const shortfall = Math.max(
    0,
    transfer.quantity - (Number(received) || 0) - (Number(damaged) || 0),
  );

  const onSubmit = (values: {
    receivedQuantity: number;
    damagedQuantity: number;
    note?: string;
  }) => {
    if (values.receivedQuantity + values.damagedQuantity > transfer.quantity) {
      setError("damagedQuantity", {
        message: `Arrived and damaged cannot exceed the ${transfer.quantity} sent.`,
      });
      return;
    }
    receiveTransfer.mutate(
      {
        transferId: transfer._id,
        data: {
          receivedQuantity: values.receivedQuantity,
          damagedQuantity: values.damagedQuantity,
          ...(values.note ? { note: values.note } : {}),
        },
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          onOpenChange(false);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  return (
    <Modal
      description={`${transfer.quantity} ${transfer.sellingUnit} were sent from ${transfer.fromStore.location}.`}
      isOpen={open}
      setIsOpen={onOpenChange}
      title="Confirm received"
    >
      <form className="space-y-4" noValidate onSubmit={handleSubmit(onSubmit)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1.5" htmlFor="receive-arrived">
              Arrived in good condition
            </Label>
            <Input
              className={CONTROL_CLASSES}
              id="receive-arrived"
              min={0}
              type="number"
              {...register("receivedQuantity", { valueAsNumber: true })}
            />
            <FieldError className="mt-1" errors={[errors.receivedQuantity]} />
          </div>
          <div>
            <Label className="mb-1.5" htmlFor="receive-damaged">
              Arrived damaged
            </Label>
            <Input
              className={CONTROL_CLASSES}
              id="receive-damaged"
              min={0}
              type="number"
              {...register("damagedQuantity", { valueAsNumber: true })}
            />
            <FieldError className="mt-1" errors={[errors.damagedQuantity]} />
          </div>
        </div>
        <p className="rounded-xl bg-surface-subtle px-3 py-2 text-body text-softGray">
          {shortfall > 0
            ? `${shortfall} ${transfer.sellingUnit} would be recorded as missing.`
            : "All sent units are accounted for."}
        </p>
        <div>
          <Label className="mb-1.5" htmlFor="receive-note">
            Note (optional)
          </Label>
          <Textarea
            className={TEXTAREA_CLASSES}
            id="receive-note"
            placeholder="e.g. One carton was torn on the way."
            {...register("note")}
          />
        </div>
        <p className="text-micro leading-5 text-softGray">
          Damaged units are added to this location&apos;s damaged stock. Missing
          units are recorded on this transfer, not added anywhere.
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            className="h-11 rounded-full"
            onClick={() => onOpenChange(false)}
            type="button"
            variant="outline"
          >
            Keep tracking
          </Button>
          <ActionBtn
            className="h-11 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
            loading={receiveTransfer.isPending}
            text={
              <>
                <CheckCircle2 aria-hidden="true" />
                {receiveTransfer.isPending
                  ? "Confirming…"
                  : "Confirm received"}
              </>
            }
            type="submit"
          />
        </div>
      </form>
    </Modal>
  );
}

function CancelDialog({
  open,
  onOpenChange,
  transfer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transfer: StockTransferDetail;
}) {
  const cancelTransfer = useCancelTransfer();
  const { register, handleSubmit } = useForm({
    resolver: zodResolver(cancelTransferFormSchema),
    defaultValues: { reason: "" },
  });

  const onSubmit = (values: { reason?: string }) => {
    cancelTransfer.mutate(
      {
        transferId: transfer._id,
        data: values.reason ? { reason: values.reason } : {},
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          onOpenChange(false);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  return (
    <Modal
      description="No stock moves for a cancelled transfer. This cannot be undone."
      isOpen={open}
      setIsOpen={onOpenChange}
      title="Cancel this transfer?"
    >
      <form className="space-y-4" noValidate onSubmit={handleSubmit(onSubmit)}>
        <div>
          <Label className="mb-1.5" htmlFor="cancel-reason">
            Reason (optional)
          </Label>
          <Textarea
            className={TEXTAREA_CLASSES}
            id="cancel-reason"
            placeholder="e.g. Requested the wrong location."
            {...register("reason")}
          />
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            className="h-11 rounded-full"
            onClick={() => onOpenChange(false)}
            type="button"
            variant="outline"
          >
            Keep transfer
          </Button>
          <ActionBtn
            className="h-11 rounded-full"
            loading={cancelTransfer.isPending}
            text={
              cancelTransfer.isPending ? "Cancelling…" : "Cancel transfer"
            }
            type="submit"
            variant="destructive"
          />
        </div>
      </form>
    </Modal>
  );
}

function CourierCard({ transfer }: { transfer: StockTransferDetail }) {
  if (!transfer.carrier && !transfer.courierName && !transfer.courierPhone && !transfer.trackingNumber) {
    return null;
  }
  return (
    <section className="rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
      <h2 className="font-semibold text-mainBlack">Delivery details</h2>
      <ul className="mt-4 space-y-3 text-body">
        {transfer.carrier && (
          <li className="flex items-center gap-3">
            <Truck aria-hidden="true" className="size-4 text-softGray" />
            <span className="text-softGray">Moved by</span>
            <span className="ml-auto font-medium text-mainBlack">
              {TRANSFER_CARRIER_LABELS[transfer.carrier]}
            </span>
          </li>
        )}
        {transfer.courierName && (
          <li className="flex items-center gap-3">
            <User aria-hidden="true" className="size-4 text-softGray" />
            <span className="text-softGray">Rider</span>
            <span className="ml-auto font-medium text-mainBlack">
              {transfer.courierName}
            </span>
          </li>
        )}
        {transfer.courierPhone && (
          <li className="flex items-center gap-3">
            <Phone aria-hidden="true" className="size-4 text-softGray" />
            <span className="text-softGray">Phone</span>
            <a
              className="ml-auto font-medium text-mainBlack hover:underline"
              href={`tel:${transfer.courierPhone}`}
            >
              {transfer.courierPhone}
            </a>
          </li>
        )}
        {transfer.trackingNumber && (
          <li className="flex items-center gap-3">
            <Package aria-hidden="true" className="size-4 text-softGray" />
            <span className="text-softGray">Waybill</span>
            <span className="ml-auto font-medium text-mainBlack">
              {transfer.trackingNumber}
            </span>
          </li>
        )}
      </ul>
    </section>
  );
}

function ReceiptCard({ transfer }: { transfer: StockTransferDetail }) {
  if (transfer.status !== "received") return null;
  const missing = transfer.shortfallQuantity ?? 0;
  const damaged = transfer.damagedQuantity ?? 0;
  return (
    <section className="rounded-2xl border border-status-healthy/25 bg-status-healthy-bg/60 p-5 sm:p-6">
      <h2 className="font-semibold text-status-healthy">Received</h2>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
        <div className="rounded-2xl bg-surface-subtle p-3">
          <dt className="text-micro text-softGray">Arrived</dt>
          <dd className="mt-1 text-lg font-semibold text-mainBlack">
            {transfer.receivedQuantity ?? 0}
          </dd>
        </div>
        <div className="rounded-2xl bg-surface-subtle p-3">
          <dt className="text-micro text-softGray">Damaged</dt>
          <dd className="mt-1 text-lg font-semibold text-status-low">
            {damaged}
          </dd>
        </div>
        <div className="rounded-2xl bg-surface-subtle p-3">
          <dt className="text-micro text-softGray">Missing</dt>
          <dd className="mt-1 text-lg font-semibold text-status-out">
            {missing}
          </dd>
        </div>
      </dl>
      {transfer.receiveNote && (
        <p className="mt-4 rounded-xl bg-surface-subtle px-3 py-2 text-body text-mainBlack">
          {transfer.receiveNote}
        </p>
      )}
      <p className="mt-3 text-micro text-softGray">
        Confirmed by {transfer.receivedByName ?? "a team member"} ·{" "}
        {formatDateTime(transfer.receivedAt)}
      </p>
    </section>
  );
}

function CancelledCard({ transfer }: { transfer: StockTransferDetail }) {
  if (transfer.status !== "cancelled") return null;
  return (
    <section className="rounded-2xl border border-status-out/25 bg-status-out-bg p-5 text-body text-status-out sm:p-6">
      <h2 className="font-semibold">Transfer cancelled</h2>
      <p className="mt-1">
        {transfer.cancelReason ?? "No reason recorded."}
      </p>
      <p className="mt-2 text-micro">
        {formatDateTime(transfer.cancelledAt)}
      </p>
    </section>
  );
}

function Timeline({ transfer }: { transfer: StockTransferDetail }) {
  return (
    <section className="rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
      <h2 className="font-semibold text-mainBlack">Tracking timeline</h2>
      <ol className="mt-5 space-y-0">
        {transfer.events.map((event, index) => {
          const Icon = EVENT_ICONS[event.type];
          const isLast = index === transfer.events.length - 1;
          return (
            <li className="relative flex gap-3 pb-6 last:pb-0" key={`${event.type}-${event.at}`}>
              {!isLast && (
                <span
                  aria-hidden="true"
                  className="absolute left-4 top-9 h-[calc(100%-2rem)] w-px bg-border-soft"
                />
              )}
              <span
                className={`grid size-8 shrink-0 place-items-center rounded-full ${EVENT_TONES[event.type]}`}
              >
                <Icon aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0 pt-0.5">
                <p className="text-body font-medium text-mainBlack">
                  {TRANSFER_EVENT_LABELS[event.type]}
                </p>
                <p className="mt-0.5 text-micro text-softGray">
                  {event.byName} · {formatDateTime(event.at)}
                </p>
                {event.note && (
                  <p className="mt-2 rounded-xl bg-surface-subtle px-3 py-2 text-body text-mainBlack">
                    {event.note}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export default function ViewTransfer() {
  const { transferId = "" } = useParams();
  const transferQuery = useTransfer(transferId);
  const transfer = transferQuery.data?.body;
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  if (transferQuery.isPending) {
    return (
      <div className="container mx-auto px-4 pb-8">
        <div
          aria-label="Loading transfer"
          className="h-64 animate-pulse rounded-2xl bg-surface-subtle motion-reduce:animate-none"
          role="status"
        />
      </div>
    );
  }

  if (transferQuery.isError || !transfer) {
    return (
      <div className="container mx-auto px-4 pb-8">
        <div className="rounded-2xl border border-status-out/30 bg-status-out-bg p-6 text-body text-status-out">
          This transfer could not be loaded. It may have been removed, or the
          link is wrong.
        </div>
        <ButtonLink
          className="mt-4 h-11 rounded-full"
          to="/dashboard/transfers"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
          Back to transfers
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          className="inline-flex min-h-11 items-center gap-2 rounded-full text-body font-medium text-softGray transition-colors hover:text-mainBlack focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
          to="/dashboard/transfers"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Back to transfers
        </Link>
        {transfer.status === "requested" && (
          <Button
            className="h-11 rounded-full"
            onClick={() => setCancelOpen(true)}
            type="button"
            variant="outline"
          >
            <XCircle aria-hidden="true" />
            Cancel transfer
          </Button>
        )}
      </div>

      <SummaryCard transfer={transfer} />
      <EtaBanner transfer={transfer} />
      {transfer.status === "requested" && (
        <PickList
          description="Tick it off once the stock is in hand for dispatch."
          items={[
            {
              key: `transfer:${transfer._id}`,
              productId: transfer.productId,
              variantKey: transfer.variantKey ?? null,
              name: transfer.productName,
              sku: null,
              quantity: transfer.quantity,
              binLocation: transfer.fromBinLocation ?? null,
            },
          ]}
          locationLabel={transfer.fromStore.location}
          scope={`transfer:${transfer._id}`}
          title="Pick before dispatch"
        />
      )}
      <DispatchSection transfer={transfer} />
      <CourierCard transfer={transfer} />
      {transfer.status === "in_transit" && (
        <section className="flex flex-col gap-3 rounded-2xl border border-border-soft bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <h2 className="font-semibold text-mainBlack">
              Confirm the delivery
            </h2>
            <p className="mt-1 text-body text-softGray">
              {transfer.toStore.location} confirms what actually arrived.
            </p>
          </div>
          <Button
            className="h-11 shrink-0 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
            onClick={() => setReceiveOpen(true)}
            type="button"
          >
            <CheckCircle2 aria-hidden="true" />
            Confirm received
          </Button>
        </section>
      )}
      <ReceiptCard transfer={transfer} />
      <CancelledCard transfer={transfer} />
      <Timeline transfer={transfer} />

      {receiveOpen && (
        <ReceiveDialog
          onOpenChange={setReceiveOpen}
          open={receiveOpen}
          transfer={transfer}
        />
      )}
      {cancelOpen && (
        <CancelDialog
          onOpenChange={setCancelOpen}
          open={cancelOpen}
          transfer={transfer}
        />
      )}
    </div>
  );
}
