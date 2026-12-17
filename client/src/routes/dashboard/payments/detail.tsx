import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import {
  ArrowLeft,
  Copy,
  Download,
  MessageCircle,
  ReceiptText,
  Undo2,
} from "lucide-react";
import { useParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { FormBox } from "@/components/ui/formbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  downloadPaymentReceipt,
  usePayment,
  useRecordPaymentRefund,
} from "@/features/payments/api";
import { PAYMENT_STATUS_CLASSES, PAYMENT_STATUS_LABELS } from "@/lib/status";
import { formatDate, formatKobo } from "@/lib/utils";
import { paymentRefundFormSchema } from "@/lib/validations";

type RefundFormData = z.infer<typeof paymentRefundFormSchema>;

const PROVIDER_LABELS = {
  paystack: "Paystack",
  cash: "Cash",
  manual: "Bank transfer",
} as const;

const REFUND_METHOD_LABELS = {
  "bank-transfer": "Bank transfer",
  cash: "Cash",
  paystack: "Paystack dashboard",
} as const;

function PaymentDetailSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading payment"
      className="container mx-auto space-y-5 px-4 pb-8"
      role="status"
    >
      <span className="sr-only">Loading payment…</span>
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 shrink-0 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-7 w-52 max-w-[55vw]" />
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(18rem,0.9fr)]">
        <div className="space-y-5">
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-52 rounded-2xl" />
        </div>
        <div className="space-y-5">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export default function PaymentDetail() {
  const { paymentId = "" } = useParams();
  const paymentQuery = usePayment(paymentId);
  const recordRefund = useRecordPaymentRefund();
  const [downloading, setDownloading] = useState(false);

  const payment = paymentQuery.data?.body;

  const {
    register: registerRefund,
    handleSubmit: handleRefundSubmit,
    control: refundControl,
    reset: resetRefund,
    formState: { errors: refundErrors },
  } = useForm<RefundFormData>({
    resolver: zodResolver(paymentRefundFormSchema),
    mode: "onChange",
    defaultValues: { amount: "", method: "bank-transfer", note: "" },
  });

  // Prefill the full refundable amount once the payment loads, so a full refund
  // is one tap and a partial one is just an edit.
  const refundableKobo = payment?.refundableKobo ?? 0;
  useEffect(() => {
    if (refundableKobo <= 0) return;
    resetRefund({
      amount: String(refundableKobo / 100),
      method: "bank-transfer",
      note: "",
    });
  }, [refundableKobo, resetRefund]);

  if (paymentQuery.isPending) return <PaymentDetailSkeleton />;

  if (paymentQuery.isError || !payment) {
    return (
      <div className="container mx-auto space-y-4 px-4 pb-8">
        <ButtonLink
          aria-label="Back to payments"
          className="flex size-11 items-center justify-center rounded-full p-2"
          to="/dashboard/payments"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
        </ButtonLink>
        <p className="text-body text-destructive" role="alert">
          Could not load this payment. It may have been removed.
        </p>
      </div>
    );
  }

  const copyLink = async () => {
    const link = payment.receipt.publicInvoiceUrl ?? payment.receipt.pdfUrl;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Receipt link copied.");
    } catch {
      toast.error("Could not copy the link. Select it manually instead.");
    }
  };

  const downloadReceipt = async () => {
    setDownloading(true);
    try {
      const blob = await downloadPaymentReceipt(payment._id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `receipt-${payment.reference}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not download the receipt.",
      );
    } finally {
      setDownloading(false);
    }
  };

  const submitRefund = (values: RefundFormData) => {
    const amountKobo = Math.round(Number(values.amount) * 100);
    if (amountKobo > payment.refundableKobo) {
      toast.error(`You can refund up to ${formatKobo(payment.refundableKobo)}.`);
      return;
    }

    recordRefund.mutate(
      {
        paymentId: payment._id,
        data: {
          amountKobo,
          method: values.method,
          ...(values.note && { note: values.note }),
        },
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          resetRefund({ amount: "", method: "bank-transfer", note: "" });
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  const dispute = payment.dispute;

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <ButtonLink
            aria-label="Back to payments"
            className="flex size-11 shrink-0 items-center justify-center rounded-full p-2"
            to="/dashboard/payments"
            variant="outline"
          >
            <ArrowLeft aria-hidden="true" />
          </ButtonLink>
          <div className="min-w-0">
            <p className="text-caption font-medium text-ink-500">Payment</p>
            <h1 className="flex min-w-0 items-center gap-2 text-title font-semibold text-mainBlack lg:text-heading">
              <span className="truncate">{payment.reference}</span>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-micro font-medium ${PAYMENT_STATUS_CLASSES[payment.status]}`}
              >
                {PAYMENT_STATUS_LABELS[payment.status]}
              </span>
            </h1>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(18rem,0.9fr)]">
        <div className="min-w-0 space-y-5">
          <section className="rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <p className="text-caption text-ink-500">Amount received</p>
            <p className="mt-1 text-display font-semibold tabular-nums text-mainBlack">
              {formatKobo(payment.amountKobo)}
            </p>
            <p className="mt-2 text-body text-ink-500">
              {PROVIDER_LABELS[payment.provider]}
              {payment.channel ? ` · ${payment.channel}` : ""} ·{" "}
              {formatDate(payment.paidAt ?? payment.createdAt)}
            </p>
            {payment.refundedKobo > 0 && (
              <p className="mt-1 text-caption text-status-out">
                {formatKobo(payment.refundedKobo)} refunded ·{" "}
                {formatKobo(payment.refundableKobo)} left
              </p>
            )}
          </section>

          {dispute && (
            <section className="rounded-2xl border border-border-soft bg-surface-warm p-5 sm:p-6">
              <h2 className="font-semibold text-warm-ink">
                {dispute.outcome === "pending"
                  ? "Chargeback in progress"
                  : dispute.outcome === "won"
                    ? "Chargeback won"
                    : "Chargeback lost"}
              </h2>
              <p className="mt-2 text-body text-warm-ink">
                {dispute.outcome === "pending"
                  ? `The customer's bank is reviewing ${formatKobo(dispute.amountKobo)}. Send evidence in Paystack before the deadline, or the money goes back.`
                  : dispute.outcome === "won"
                    ? `The bank decided in your favour. The ${formatKobo(dispute.amountKobo)} stays with you.`
                    : `${formatKobo(dispute.amountKobo)} went back to the customer and the invoice balance is open again. Any dispute fee is taken from your settlement, not from Ownashop.`}
              </p>
              {dispute.reason && (
                <p className="mt-1 text-caption text-ink-500">
                  Reason given: {dispute.reason}
                </p>
              )}
            </section>
          )}

          <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
            <h2 className="font-semibold text-mainBlack">Payment details</h2>
            <dl className="divide-y divide-border-soft text-body">
              {[
                ["Reference", payment.reference],
                ["Status", PAYMENT_STATUS_LABELS[payment.status]],
                ["Method", PROVIDER_LABELS[payment.provider]],
                ["Channel", payment.channel ?? "—"],
                [
                  "Paid",
                  payment.paidAt ? formatDate(payment.paidAt) : "Not paid yet",
                ],
                ["Recorded", formatDate(payment.createdAt)],
                ["Recorded by", payment.recordedBy ?? "System"],
                ...(payment.business
                  ? [
                      [
                        "Business",
                        `${payment.business.name}${payment.business.location ? ` · ${payment.business.location}` : ""}`,
                      ],
                    ]
                  : []),
              ].map(([label, value]) => (
                <div
                  className="flex items-start justify-between gap-4 py-2.5"
                  key={label}
                >
                  <dt className="shrink-0 text-softGray">{label}</dt>
                  <dd className="min-w-0 break-words text-right font-medium text-mainBlack">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            {payment.note && (
              <p className="rounded-xl bg-surface-subtle px-3 py-2 text-body text-mainBlack">
                {payment.note}
              </p>
            )}
          </section>

          {payment.invoice && (
            <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold text-mainBlack">Invoice</h2>
                <ButtonLink
                  className="h-11 rounded-full px-3 text-micro"
                  to={`/dashboard/invoices/${encodeURIComponent(payment.invoice._id)}`}
                  variant="outline"
                >
                  View invoice
                </ButtonLink>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-body sm:grid-cols-4">
                <div>
                  <dt className="text-micro text-softGray">Number</dt>
                  <dd className="mt-0.5 font-semibold text-mainBlack">
                    {payment.invoice.number}
                  </dd>
                </div>
                <div>
                  <dt className="text-micro text-softGray">Status</dt>
                  <dd className="mt-0.5 font-semibold capitalize text-mainBlack">
                    {payment.invoice.status}
                  </dd>
                </div>
                <div>
                  <dt className="text-micro text-softGray">Total</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-mainBlack">
                    {formatKobo(payment.invoice.totalKobo)}
                  </dd>
                </div>
                <div>
                  <dt className="text-micro text-softGray">Balance</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-mainBlack">
                    {formatKobo(payment.invoice.balanceKobo)}
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {payment.refunds.length > 0 && (
            <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold text-mainBlack">Refunds</h2>
                <p className="text-micro text-softGray">
                  {formatKobo(payment.refundedKobo)} of{" "}
                  {formatKobo(payment.amountKobo)} returned
                </p>
              </div>
              <ul className="divide-y divide-border-soft">
                {payment.refunds.map((refund, index) => (
                  <li
                    className="py-3 first:pt-0 last:pb-0"
                    key={`${refund.createdAt}-${index}`}
                  >
                    <p className="font-medium tabular-nums text-mainBlack">
                      {formatKobo(refund.amountKobo)}
                    </p>
                    <p className="text-caption text-ink-500">
                      {REFUND_METHOD_LABELS[refund.method]} ·{" "}
                      {formatDate(refund.createdAt)}
                    </p>
                    {refund.note && (
                      <p className="truncate text-caption text-ink-500">
                        {refund.note}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="min-w-0 space-y-5 lg:sticky lg:top-24 lg:self-start">
          {payment.invoice && (
            <section className="space-y-2 rounded-2xl border border-border-soft bg-card p-5">
              <h2 className="font-semibold text-mainBlack">Customer</h2>
              <p className="truncate text-body font-medium text-mainBlack">
                {payment.invoice.customerName}
              </p>
              <p className="truncate text-micro text-softGray">
                {payment.invoice.customerPhone}
              </p>
            </section>
          )}

          {payment.status === "succeeded" && payment.refundableKobo > 0 && (
            <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5">
              <h2 className="font-semibold text-mainBlack">Record a refund</h2>
              <p className="text-micro text-softGray">
                Only after you have actually sent the money back. This reopens
                the invoice balance so your books match your bank; Ownashop never
                moves the money itself.
              </p>
              <form
                className="space-y-3"
                noValidate
                onSubmit={handleRefundSubmit(submitRefund)}
              >
                <FormBox
                  errors={refundErrors.amount}
                  id="refund-amount"
                  label="Amount (₦)"
                  name="amount"
                  register={registerRefund}
                  type="number"
                />
                <FormBox
                  control={refundControl}
                  errors={refundErrors.method}
                  id="refund-method"
                  inputType="select"
                  label="How you sent it"
                  name="method"
                  options={[
                    { name: "Bank transfer", id: "bank-transfer" },
                    { name: "Cash", id: "cash" },
                    { name: "Paystack dashboard", id: "paystack" },
                  ]}
                  register={registerRefund}
                  type="select"
                />
                <FormBox
                  errors={refundErrors.note}
                  id="refund-note"
                  label="Note (optional)"
                  name="note"
                  register={registerRefund}
                  type="text"
                />
                <ActionBtn
                  className="h-11 w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
                  loading={recordRefund.isPending}
                  text={
                    <>
                      <Undo2 aria-hidden="true" />
                      {recordRefund.isPending ? "Recording…" : "Record refund"}
                    </>
                  }
                  type="submit"
                />
              </form>
            </section>
          )}

          <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5">
            <h2 className="font-semibold text-mainBlack">Receipt</h2>
            <p className="text-micro text-softGray">
              Share the receipt with the customer or keep the PDF.
            </p>
            <p className="truncate rounded-xl bg-surface-subtle px-3 py-2 text-micro text-mainBlack">
              {payment.receipt.publicInvoiceUrl ?? payment.receipt.pdfUrl}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                className="h-11 flex-1 rounded-full px-3 text-micro"
                onClick={copyLink}
                type="button"
                variant="outline"
              >
                <Copy aria-hidden="true" />
                Copy link
              </Button>
              <Button
                className="h-11 flex-1 rounded-full bg-primary px-3 text-micro text-primary-foreground hover:bg-primary/90"
                nativeButton={false}
                render={
                  <a
                    href={payment.receipt.whatsappUrl}
                    rel="noreferrer"
                    target="_blank"
                  />
                }
              >
                <MessageCircle aria-hidden="true" />
                WhatsApp
              </Button>
            </div>
            <Button
              className="h-11 w-full rounded-full"
              disabled={downloading}
              onClick={downloadReceipt}
              type="button"
              variant="outline"
            >
              <Download aria-hidden="true" />
              {downloading ? "Preparing PDF…" : "Download PDF receipt"}
            </Button>
            <p className="flex items-center gap-1.5 text-micro text-softGray">
              <ReceiptText aria-hidden="true" className="size-3.5 shrink-0" />
              The PDF is an official receipt for this payment.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
