import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import {
  ArrowLeft,
  Copy,
  MessageCircle,
  ReceiptText,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { useParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { FormBox } from "@/components/ui/formbox";
import Modal from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useInvoice,
  useRecordInvoicePayment,
  useRotateInvoiceToken,
  useVoidInvoice,
} from "@/features/invoices/api";
import {
  useOnlineStatus,
  usePendingPayments,
  useSavePaymentOffline,
} from "@/features/invoices/use-offline-payments";
import PickList from "@/features/pick-list/pick-list";
import { ApiError } from "@/lib/api";
import { requestOfflineSync } from "@/lib/offline-db";
import {
  removeQueuedPayment,
  type QueuedPayment,
} from "@/lib/offline-payments";
import { formatDate, formatDateTime, formatKobo } from "@/lib/utils";
import { INVOICE_STATUS_CLASSES, INVOICE_STATUS_LABELS } from "@/lib/status";
import { invoicePaymentFormSchema } from "@/lib/validations";

type PaymentFormData = z.infer<typeof invoicePaymentFormSchema>;

export default function InvoiceDetail() {
  const { invoiceId = "" } = useParams();
  const invoiceQuery = useInvoice(invoiceId);
  const recordPayment = useRecordInvoicePayment();
  const voidInvoice = useVoidInvoice();
  const rotateToken = useRotateInvoiceToken();
  const isOnline = useOnlineStatus();
  const pendingPayments = usePendingPayments();
  const savePaymentOffline = useSavePaymentOffline();

  const [confirmVoid, setConfirmVoid] = useState(false);
  const [paymentToDiscard, setPaymentToDiscard] =
    useState<QueuedPayment | null>(null);
  const {
    register: registerPayment,
    handleSubmit: handlePaymentSubmit,
    control: paymentControl,
    reset: resetPayment,
    formState: { errors: paymentErrors },
  } = useForm<PaymentFormData>({
    resolver: zodResolver(invoicePaymentFormSchema),
    mode: "onChange",
    defaultValues: { amount: "", method: "cash", note: "" },
  });

  const invoice = invoiceQuery.data?.body.invoice;
  const payments = invoiceQuery.data?.body.payments ?? [];
  const pickList = invoiceQuery.data?.body.pickList;
  const payUrl = invoiceQuery.data?.body.payUrl ?? "";

  if (invoiceQuery.isPending) {
    return <InvoiceDetailSkeleton />;
  }

  if (invoiceQuery.isError || !invoice) {
    return (
      <div className="container mx-auto space-y-4 px-4 pb-8">
        <ButtonLink
          aria-label="Back to invoices"
          className="flex size-11 items-center justify-center rounded-full p-2"
          to="/dashboard/invoices"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
        </ButtonLink>
        <p className="text-body text-destructive" role="alert">
          Could not load this invoice.
        </p>
      </div>
    );
  }

  const isOpen = invoice.status === "sent" || invoice.status === "partial";
  const settledKobo = invoice.amountPaidKobo + invoice.carriedOutKobo;
  const paidPercent =
    invoice.totalKobo > 0
      ? Math.min(100, Math.round((settledKobo / invoice.totalKobo) * 100))
      : 0;
  const timeline = [...(invoice.events ?? [])].reverse();
  const shareText =
    invoice.status === "carried"
      ? `${invoice.number} from ${invoice.customer.name}: the balance was carried forward to a newer bill. View: ${payUrl}`
      : `${invoice.number} from ${invoice.customer.name}: ${formatKobo(invoice.balanceKobo)} due. View and pay here: ${payUrl}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(payUrl);
      toast.success("Payment link copied.");
    } catch {
      toast.error("Could not copy the link. Select it manually instead.");
    }
  };

  const submitPayment = (values: PaymentFormData) => {
    const data = {
      amountKobo: Math.round(Number(values.amount) * 100),
      method: values.method,
      ...(values.note && { note: values.note }),
    };

    // Saved on this phone and sent by the sync hook when the connection is
    // back. The idempotency key is generated there, so a retry is safe.
    const keepForLater = () => {
      if (!savePaymentOffline({ invoiceId: invoice._id, ...data })) {
        toast.error("Could not save this payment. Sign in again and retry.");
        return;
      }
      toast.success(
        "Saved on this phone. It will send when you're back online.",
      );
      resetPayment();
    };

    if (!isOnline) {
      keepForLater();
      return;
    }

    recordPayment.mutate(
      {
        invoiceId: invoice._id,
        data,
      },
      {
        onSuccess: (response) => {
          toast.success(
            response.body.surplusKobo > 0
              ? `${response.message} ${formatKobo(response.body.surplusKobo)} kept as customer credit.`
              : response.message,
          );
          resetPayment();
        },
        onError: (error) => {
          // The request never reached the server (or the reply was lost), so
          // keep the payment instead of throwing the trader's work away.
          if (error instanceof ApiError && error.status === 0) {
            keepForLater();
            return;
          }
          toast.error(error.message);
        },
      },
    );
  };

  const discardSavedPayment = () => {
    if (!paymentToDiscard) return;
    removeQueuedPayment(paymentToDiscard.key);
    toast.success("Saved payment discarded.");
    setPaymentToDiscard(null);
  };

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <ButtonLink
            aria-label="Back to invoices"
            className="hidden md:flex size-11 shrink-0 items-center justify-center rounded-full p-2"
            to="/dashboard/invoices"
            variant="outline"
          >
            <ArrowLeft aria-hidden="true" />
          </ButtonLink>
          <div className="min-w-0">
            <p className="text-body font-medium text-softGray">Invoice</p>
            <h1 className="flex min-w-0 items-center gap-2 text-xl font-semibold text-mainBlack lg:text-2xl">
              <span className="truncate">{invoice.number}</span>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-micro font-medium ${INVOICE_STATUS_CLASSES[invoice.status]}`}
              >
                {INVOICE_STATUS_LABELS[invoice.status]}
              </span>
            </h1>
          </div>
        </div>
        {invoice.customerId && (
          <ButtonLink
            className="h-11 w-fit max-w-full rounded-full bg-primary px-3 text-body text-primary-foreground hover:text-primary-foreground hover:bg-primary/90"
            to={`/dashboard/customers/${encodeURIComponent(invoice.customerId)}`}
            variant="outline"
          >
            <span className="truncate">{invoice.customer.name}</span>
          </ButtonLink>
        )}
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(18rem,0.9fr)]">
        <div className="min-w-0 space-y-5">
          {(invoice.status === "carried" || invoice.carriedOutKobo > 0) && (
            <section className="rounded-2xl border border-border-soft bg-surface-subtle p-4 sm:p-5">
              <h2 className="font-semibold text-mainBlack">
                Balance carried forward
              </h2>
              <p className="mt-1 text-body text-softGray">
                {invoice.status === "carried"
                  ? `The ${formatKobo(invoice.carriedOutKobo)} left on this bill was added to a newer bill, so the customer owes it once on that bill. Cancelling the newer bill brings the balance back here.`
                  : `${formatKobo(invoice.carriedOutKobo)} of this bill's balance was added to a newer bill. The customer owes that part there; cancel the newer bill to bring it back before cancelling this one.`}
              </p>
            </section>
          )}
          {pickList && invoice.status !== "void" && (
            <PickList
              items={pickList.items}
              locationLabel={pickList.location}
              scope={`invoice:${invoice._id}`}
            />
          )}
          <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <div>
              <div className="flex items-center justify-between gap-3 text-body">
                <span className="font-medium text-mainBlack">
                  Payment progress
                </span>
                <span className="font-semibold tabular-nums text-mainBlack">
                  {paidPercent}%
                </span>
              </div>
              <div
                aria-label="Invoice payment progress"
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={paidPercent}
                className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-subtle"
                role="progressbar"
              >
                <div
                  className={`h-full rounded-full ${
                    paidPercent >= 100 ? "bg-status-healthy" : "bg-primary text-primary-foreground"
                  }`}
                  style={{ width: `${paidPercent}%` }}
                />
              </div>
              <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 gap-y-1 text-micro text-softGray">
                <span>
                  {formatKobo(invoice.amountPaidKobo)} paid
                  {invoice.carriedOutKobo > 0 &&
                    ` · ${formatKobo(invoice.carriedOutKobo)} carried forward`}
                </span>
                <span>{formatKobo(invoice.balanceKobo)} left</span>
              </div>
            </div>

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-semibold text-mainBlack">Bill to</h2>
                <p className="mt-1 truncate text-body text-mainBlack">
                  {invoice.customer.name}
                </p>
                <p className="wrap-break-word text-micro text-softGray">
                  {invoice.customer.phone}
                  {invoice.customer.email ? ` · ${invoice.customer.email}` : ""}
                </p>
              </div>
              <div className="shrink-0 text-right text-micro text-softGray">
                <p>{formatDate(invoice.createdAt)}</p>
                {invoice.dueDate && <p>Due {formatDate(invoice.dueDate)}</p>}
              </div>
            </div>

            <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft">
              {invoice.items.map((item, index) => (
                <li
                  className="flex justify-between gap-3 px-4 py-3 text-body"
                  key={`${item.productId}-${index}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-mainBlack">
                      {item.name}
                    </span>
                    <span className="block wrap-break-word text-micro text-softGray">
                      {item.variantKey ? `${item.variantKey} · ` : ""}
                      {item.quantity} × {formatKobo(item.unitPriceKobo)}
                      {item.unitPriceKobo !== item.catalogueUnitPriceKobo &&
                        ` (list ${formatKobo(item.catalogueUnitPriceKobo)})`}
                    </span>
                    {item.profitKobo !== undefined && (
                      <span
                        className={`block text-micro ${
                          item.profitKobo < 0
                            ? "text-status-out"
                            : "text-status-healthy"
                        }`}
                      >
                        Profit {formatKobo(item.profitKobo)}
                        {item.costUnitPriceKobo !== undefined &&
                          ` · cost ${formatKobo(item.costUnitPriceKobo)} each`}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-semibold text-mainBlack">
                    {formatKobo(item.lineTotalKobo)}
                  </span>
                </li>
              ))}
            </ul>

            <dl className="w-full space-y-1.5 text-body sm:ml-auto sm:max-w-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-softGray">Subtotal</dt>
                <dd className="shrink-0 tabular-nums">
                  {formatKobo(invoice.subtotalKobo)}
                </dd>
              </div>
              {invoice.discountKobo > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-softGray">Discount</dt>
                  <dd className="tabular-nums">
                    -{formatKobo(invoice.discountKobo)}
                  </dd>
                </div>
              )}
              {invoice.carriedBalanceKobo > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-softGray">Previous balance</dt>
                  <dd className="tabular-nums">
                    {formatKobo(invoice.carriedBalanceKobo)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-3 border-t border-border-soft pt-1.5 font-semibold">
                <dt>Total</dt>
                <dd className="tabular-nums">
                  {formatKobo(invoice.totalKobo)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-softGray">Paid</dt>
                <dd className="tabular-nums">
                  {formatKobo(invoice.amountPaidKobo)}
                </dd>
              </div>
              {invoice.carriedOutKobo > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-softGray">Carried forward</dt>
                  <dd className="tabular-nums">
                    {formatKobo(invoice.carriedOutKobo)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-3 text-base font-semibold">
                <dt>Balance</dt>
                <dd className="tabular-nums">
                  {formatKobo(invoice.balanceKobo)}
                </dd>
              </div>
              {invoice.profitKobo !== undefined && (
                <div className="flex justify-between gap-3 border-t border-border-soft pt-1.5">
                  <dt className="text-softGray">Profit on this bill</dt>
                  <dd
                    className={`font-semibold tabular-nums ${
                      invoice.profitKobo < 0
                        ? "text-status-out"
                        : "text-status-healthy"
                    }`}
                  >
                    {formatKobo(invoice.profitKobo)}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <h2 className="font-semibold text-mainBlack">Payments</h2>
            {payments.length === 0 ? (
              <p className="text-body text-softGray">No payments recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border-soft">
                {payments.map((payment) => (
                  <li
                    className="flex items-center justify-between gap-3 py-2.5 text-body"
                    key={payment._id}
                  >
                    <span className="min-w-0">
                      <span className="block font-medium capitalize text-mainBlack">
                        {payment.provider} · {payment.status}
                      </span>
                      <span className="block truncate text-micro text-softGray">
                        {payment.reference}
                        {payment.paidAt
                          ? ` · ${formatDate(payment.paidAt)}`
                          : ""}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {formatKobo(payment.amountKobo)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <h2 className="font-semibold text-mainBlack">Timeline</h2>
            {timeline.length === 0 ? (
              <p className="text-body text-softGray">No events recorded yet.</p>
            ) : (
              <ol className="space-y-0">
                {timeline.map((event, index) => {
                  const isLast = index === timeline.length - 1;
                  return (
                    <li
                      className="relative pl-6"
                      key={`${event.type}-${event.createdAt}-${index}`}
                    >
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-0 left-1 w-0.5 bg-mainGreen/20"
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className={`absolute left-0 top-1 z-10 size-2.5 rounded-full ring-4 ring-card ${
                          event.type === "paid"
                            ? "bg-status-healthy"
                            : event.type === "void" ||
                                event.type === "dispute" ||
                                event.type === "refund"
                              ? "bg-status-out"
                              : "bg-primary text-primary-foreground"
                        }`}
                      />
                      <div className={isLast ? "" : "pb-4"}>
                        <p className="text-body text-mainBlack">
                          {event.message}
                          {event.amountKobo != null &&
                            ` · ${formatKobo(event.amountKobo)}`}
                        </p>
                        <p className="text-micro text-softGray">
                          {formatDate(event.createdAt)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        <aside className="min-w-0 space-y-5 lg:sticky lg:top-24 lg:self-start">
          <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5">
            <h2 className="font-semibold text-mainBlack">Customer link</h2>
            <p className="text-micro text-softGray">
              {invoice.status === "carried"
                ? "Anyone with this link can view the bill. It is closed; the balance sits on a newer bill."
                : invoice.carriedOutKobo > 0
                  ? "Anyone with this link can view the bill and pay the part still owed here. The carried part is on a newer bill."
                  : "Anyone with this link can view the bill and pay. No login needed."}
            </p>
            <p className="truncate rounded-xl bg-surface-subtle px-3 py-2 text-micro text-mainBlack">
              {payUrl}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                className="h-10 flex-1 rounded-full px-3 text-micro"
                onClick={copyLink}
                type="button"
                variant="outline"
              >
                <Copy aria-hidden="true" />
                Copy
              </Button>
              <Button
                className="h-10 flex-1 rounded-full bg-primary px-3 text-micro text-primary-foreground hover:bg-primary/90"
                nativeButton={false}
                render={
                  <a href={whatsappUrl} rel="noreferrer" target="_blank" />
                }
              >
                <MessageCircle aria-hidden="true" />
                WhatsApp
              </Button>
            </div>
            <Button
              className="h-9 w-full rounded-full text-micro"
              disabled={rotateToken.isPending}
              onClick={() =>
                rotateToken.mutate(invoice._id, {
                  onSuccess: () => toast.success("Old links no longer work."),
                  onError: (error) => toast.error(error.message),
                })
              }
              type="button"
              variant="ghost"
            >
              Rotate link (cancel the old one)
            </Button>
          </section>

          {(!isOnline || pendingPayments.length > 0) && (
            <section className="rounded-2xl border border-dashed border-border-soft bg-surface-subtle p-4">
              <p className="flex items-center gap-2 text-caption font-medium text-mainBlack">
                <WifiOff className="size-3.5 text-status-low" />
                {isOnline ? "Sending saved payments" : "You're offline"}
              </p>
              <p className="mt-1 text-micro leading-5 text-softGray">
                {isOnline
                  ? pendingPayments.some((entry) => entry.lastError)
                    ? "Payments that could not send stay here until you retry or discard them."
                    : "Payments saved on this phone are sent automatically."
                  : "Payments recorded now are saved on this phone and sent when you're back online."}
              </p>
              {pendingPayments.length > 0 && (
                <ul className="mt-3 space-y-2 border-t border-border-soft pt-3">
                  {pendingPayments.map((entry) => {
                    const failed = Boolean(entry.lastError);
                    return (
                      <li
                        key={entry.key}
                        className="rounded-xl border border-border-soft bg-card p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-body font-medium text-mainBlack">
                              {formatKobo(entry.amountKobo)} ·{" "}
                              {entry.method === "cash"
                                ? "Cash"
                                : "Bank transfer"}
                            </p>
                            <p className="mt-0.5 text-micro text-softGray">
                              Saved {formatDateTime(entry.createdAt)}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-1 text-micro font-medium ${
                              failed
                                ? "bg-status-out-bg text-status-out"
                                : "bg-surface-subtle text-softGray"
                            }`}
                          >
                            {failed ? "Could not send" : "Waiting to sync"}
                          </span>
                        </div>
                        {entry.lastError && (
                          <p
                            className="mt-2 text-micro font-medium text-status-out"
                            role="alert"
                          >
                            {entry.lastError}
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap justify-end gap-2">
                          {isOnline && failed && (
                            <Button
                              className="h-11 rounded-full px-3 text-micro"
                              onClick={() => requestOfflineSync()}
                              type="button"
                              variant="outline"
                            >
                              <RefreshCw aria-hidden="true" />
                              Try again
                            </Button>
                          )}
                          <Button
                            className="h-11 rounded-full px-3 text-micro text-status-out"
                            onClick={() => setPaymentToDiscard(entry)}
                            type="button"
                            variant="ghost"
                          >
                            Discard
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {isOpen && (
            <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5">
              <h2 className="font-semibold text-mainBlack">Record a payment</h2>
              <p className="text-micro text-softGray">
                For cash or a transfer you confirmed yourself. Card and transfer
                payments from the customer link are recorded automatically.
                Only confirm after the money is in your bank account.
              </p>
              <form
                className="space-y-3"
                noValidate
                onSubmit={handlePaymentSubmit(submitPayment)}
              >
                <FormBox
                  errors={paymentErrors.amount}
                  id="payment-amount"
                  label="Amount (₦)"
                  name="amount"
                  placeholder={(invoice.balanceKobo / 100).toString()}
                  register={registerPayment}
                  type="number"
                />
                <FormBox
                  control={paymentControl}
                  errors={paymentErrors.method}
                  id="payment-method"
                  inputType="select"
                  label="Method"
                  name="method"
                  options={[
                    { name: "Cash", id: "cash" },
                    { name: "Bank transfer (confirmed)", id: "manual" },
                  ]}
                  register={registerPayment}
                  type="select"
                />
                <FormBox
                  errors={paymentErrors.note}
                  id="payment-note"
                  label="Note (optional)"
                  name="note"
                  register={registerPayment}
                  type="text"
                />
                <ActionBtn
                  className="h-11 w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
                  loading={recordPayment.isPending}
                  text={
                    <>
                      <ReceiptText aria-hidden="true" />
                      {recordPayment.isPending
                        ? "Recording…"
                        : "Record payment"}
                    </>
                  }
                  type="submit"
                />
              </form>
            </section>
          )}

          {invoice.status !== "void" &&
            invoice.status !== "carried" &&
            invoice.carriedOutKobo === 0 &&
            invoice.amountPaidKobo === 0 && (
            <Button
              className="h-11 w-full rounded-full text-status-out"
              onClick={() => setConfirmVoid(true)}
              type="button"
              variant="outline"
            >
              Cancel this invoice
            </Button>
          )}
        </aside>
      </div>

      <Modal
        description="The invoice is cancelled and any stock it deducted is returned to the location. This cannot be undone."
        isOpen={confirmVoid}
        setIsOpen={setConfirmVoid}
        title={`Cancel ${invoice.number}?`}
      >
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          <Button
            onClick={() => setConfirmVoid(false)}
            type="button"
            variant="outline"
          >
            Keep invoice
          </Button>
          <Button
            className="bg-status-out text-white hover:bg-status-out/90 dark:text-lime-ink"
            disabled={voidInvoice.isPending}
            onClick={() =>
              voidInvoice.mutate(invoice._id, {
                onSuccess: (response) => {
                  toast.success(response.message);
                  setConfirmVoid(false);
                },
                onError: (error) => toast.error(error.message),
              })
            }
            type="button"
          >
            Cancel invoice
          </Button>
        </div>
      </Modal>

      <Modal
        description={
          paymentToDiscard
            ? `This removes the ${formatKobo(paymentToDiscard.amountKobo)} ${paymentToDiscard.method === "cash" ? "cash" : "bank transfer"} payment saved on this phone. It was not sent to the business and cannot be undone.`
            : undefined
        }
        isOpen={Boolean(paymentToDiscard)}
        setIsOpen={(open) => {
          if (!open) setPaymentToDiscard(null);
        }}
        title="Discard saved payment?"
      >
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          <Button
            onClick={() => setPaymentToDiscard(null)}
            type="button"
            variant="outline"
          >
            Keep payment
          </Button>
          <Button
            className="bg-status-out text-white hover:bg-status-out/90 dark:text-lime-ink"
            onClick={discardSavedPayment}
            type="button"
          >
            Discard payment
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function InvoiceDetailSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading invoice"
      className="container mx-auto space-y-5 px-4 pb-8"
      role="status"
    >
      <span className="sr-only">Loading invoice…</span>

      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Skeleton className="size-11 shrink-0 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-7 w-44 max-w-[55vw]" />
          </div>
        </div>
        <Skeleton className="hidden h-11 w-28 rounded-full sm:block" />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(18rem,0.9fr)]">
        <div className="space-y-5">
          <div className="space-y-5 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-3.5 w-10" />
              </div>
              <Skeleton className="h-2.5 w-full rounded-full" />
              <div className="flex items-center justify-between">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-3 w-20" />
              </div>
            </div>

            <div className="flex items-start justify-between gap-3 border-t border-border-soft pt-4">
              <div className="space-y-2">
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-40 max-w-full" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-border-soft p-4">
              {Array.from({ length: 3 }, (_, index) => (
                <div
                  className="flex items-center justify-between gap-3"
                  key={index}
                >
                  <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-32 max-w-full" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                  <Skeleton className="h-3.5 w-16" />
                </div>
              ))}
            </div>

            <div className="ml-auto max-w-xs space-y-2">
              {Array.from({ length: 4 }, (_, index) => (
                <div
                  className="flex items-center justify-between gap-3"
                  key={index}
                >
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-3 w-16" />
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-3/4" />
          </div>

          <div className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <Skeleton className="h-4 w-24" />
            {Array.from({ length: 2 }, (_, index) => (
              <div className="flex gap-3" key={index}>
                <Skeleton className="mt-1 size-2.5 shrink-0 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-3/4 max-w-full" />
                  <Skeleton className="h-2.5 w-20" />
                </div>
              </div>
            ))}
          </div>
        </div>

        <aside className="space-y-5">
          <div className="space-y-3 rounded-2xl border border-border-soft bg-card p-5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-9 w-full rounded-xl" />
            <div className="flex gap-2">
              <Skeleton className="h-10 flex-1 rounded-full" />
              <Skeleton className="h-10 flex-1 rounded-full" />
            </div>
            <Skeleton className="h-9 w-full rounded-full" />
          </div>

          <div className="space-y-3 rounded-2xl border border-border-soft bg-card p-5">
            <Skeleton className="h-4 w-32" />
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton className="h-11 w-full rounded-xl" key={index} />
            ))}
            <Skeleton className="h-11 w-full rounded-full" />
          </div>
        </aside>
      </div>
    </div>
  );
}
