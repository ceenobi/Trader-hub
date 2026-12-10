import { useState } from "react";
import { ArrowLeft, Coins, CreditCard, Mail, MessageCircle, Pencil, Phone, ReceiptText, Trash2, UserRound } from "lucide-react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import Modal from "@/components/ui/modal";
import CustomerForm from "@/features/customers/customer-form";
import {
  useCustomer,
  useDeleteCustomer,
  useUpdateCustomer,
} from "@/features/customers/api";
import { formatDate, formatKobo } from "@/lib/utils";

const PROFILE_LABELS = {
  retail: "Retail",
  semiWholesale: "Semi-wholesale",
  bulkImporter: "Bulk importer",
} as const;

// Nigerian numbers are usually written 0803…; WhatsApp needs the 234 form.
const toWhatsAppNumber = (phone: string): string => {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("234")) return digits;
  if (digits.startsWith("0")) return `234${digits.slice(1)}`;
  return digits;
};

const STATUS_CLASSES: Record<string, string> = {
  sent: "bg-status-low-bg text-status-low",
  partial: "bg-status-low-bg text-status-low",
  paid: "bg-status-healthy-bg text-status-healthy",
  void: "bg-surface-subtle text-softGray",
  draft: "bg-surface-subtle text-softGray",
};

export default function CustomerDetail() {
  const { customerId = "" } = useParams();
  const navigate = useNavigate();
  const customerQuery = useCustomer(customerId);
  const updateCustomer = useUpdateCustomer();
  const deleteCustomer = useDeleteCustomer();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const customer = customerQuery.data?.body.customer;
  const invoices = customerQuery.data?.body.invoices ?? [];

  if (customerQuery.isPending) {
    return (
      <div className="container mx-auto px-4 pb-8">
        <div className="h-48 animate-pulse rounded-3xl border border-border-soft bg-surface-subtle" />
      </div>
    );
  }

  if (customerQuery.isError || !customer) {
    return (
      <div className="container mx-auto space-y-4 px-4 pb-8">
        <ButtonLink
          aria-label="Back to customers"
          className="flex size-11 items-center justify-center rounded-full p-2"
          to="/dashboard/customers"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
        </ButtonLink>
        <p className="text-sm text-destructive" role="alert">
          Could not load this customer. They may have been removed.
        </p>
      </div>
    );
  }

  return (
    <div className="container mx-auto space-y-6 px-4 pb-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="hidden md:flex min-w-0 items-center gap-3">
          <ButtonLink
            aria-label="Back to customers"
            className="flex size-11 shrink-0 items-center justify-center rounded-full p-2"
            to="/dashboard/customers"
            variant="outline"
          >
            <ArrowLeft aria-hidden="true" />
          </ButtonLink>
          <div className="min-w-0">
            <p className="text-sm font-medium text-softGray">Customer</p>
            <h1 className="truncate text-xl font-semibold text-mainBlack lg:text-2xl">
              {customer.name}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink
            className="h-11 rounded-full bg-mainGreen px-4 text-white hover:bg-mainGreen/90"
            to={`/dashboard/invoices/new?customerId=${encodeURIComponent(customer._id)}`}
          >
            <ReceiptText aria-hidden="true" />
            New invoice
          </ButtonLink>
          <Button
            className="h-11 rounded-full"
            onClick={() => setEditing((current) => !current)}
            type="button"
            variant="outline"
          >
            <Pencil aria-hidden="true" />
            {editing ? "Close edit" : "Edit"}
          </Button>
          <Button
            aria-label={`Remove ${customer.name}`}
            className="h-11 rounded-full text-status-out"
            onClick={() => setConfirmDelete(true)}
            type="button"
            variant="outline"
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        <Card className="border-0 bg-brand-forest text-white" size="sm">
          <CardHeader>
            <CardTitle className="text-xs font-medium text-white/70">
              Owed
            </CardTitle>
            <CardAction>
              <span className="grid size-8 place-items-center rounded-full bg-white/15 text-white">
                <Coins aria-hidden="true" className="size-4" />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p
              className={`text-2xl font-semibold ${
                customer.balanceKobo > 0 ? "text-status-low-bg" : "text-white"
              }`}
            >
              {formatKobo(customer.balanceKobo ?? 0)}
            </p>
            <p className="mt-1 text-xs text-white/70">
              {customer.openInvoices} open{" "}
              {customer.openInvoices === 1 ? "invoice" : "invoices"}
            </p>
          </CardContent>
        </Card>
        <Card className="border-0 bg-brand-soft" size="sm">
          <CardHeader>
            <CardTitle className="text-xs font-medium text-softGray">
              Credit
            </CardTitle>
            <CardAction>
              <span className="grid size-8 place-items-center rounded-full bg-white text-mainGreen">
                <CreditCard aria-hidden="true" className="size-4" />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-mainBlack">
              {customer.creditLimitKobo == null
                ? "No limit"
                : formatKobo(customer.creditLimitKobo)}
            </p>
            <p className="mt-1 text-xs text-softGray">
              {formatKobo(customer.creditBalanceKobo ?? 0)} held as credit
            </p>
          </CardContent>
        </Card>
        <Card className="border-0 bg-surface-warm" size="sm">
          <CardHeader>
            <CardTitle className="text-xs font-medium text-warm-ink/70">
              Contact
            </CardTitle>
            <CardAction>
              <span className="grid size-8 place-items-center rounded-full bg-white/70 text-warm-ink">
                <UserRound aria-hidden="true" className="size-4" />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p className="truncate text-sm font-medium text-warm-ink">
              {customer.phone}
            </p>
            <p className="truncate text-xs text-warm-ink/70">
              {customer.email ?? "No email"}
            </p>
            <p className="mt-1 text-xs text-warm-ink/70">
              {PROFILE_LABELS[customer.priceProfile]} pricing
            </p>
            <div className="mt-3 flex gap-2">
              <Button
                aria-label={`Call ${customer.name}`}
                className="h-11 flex-1 rounded-full bg-white/70 text-warm-ink hover:bg-white"
                render={
                  <a
                    href={`tel:${customer.phone.replace(/[^\d+]/g, "")}`}
                  />
                }
                variant="outline"
              >
                <Phone aria-hidden="true" />
              </Button>
              <Button
                aria-label={`Message ${customer.name} on WhatsApp`}
                className="h-11 flex-1 rounded-full bg-white/70 text-warm-ink hover:bg-white"
                render={
                  <a
                    href={`https://wa.me/${toWhatsAppNumber(customer.phone)}`}
                    rel="noreferrer"
                    target="_blank"
                  />
                }
                variant="outline"
              >
                <MessageCircle aria-hidden="true" />
              </Button>
              {customer.email && (
                <Button
                  aria-label={`Email ${customer.name}`}
                  className="h-11 flex-1 rounded-full bg-white/70 text-warm-ink hover:bg-white"
                  render={<a href={`mailto:${customer.email}`} />}
                  variant="outline"
                >
                  <Mail aria-hidden="true" />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </section>

      {editing && (
        <section className="rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
          <h2 className="mb-4 font-semibold text-mainBlack">Edit customer</h2>
          <CustomerForm
            initial={customer}
            isSaving={updateCustomer.isPending}
            onCancel={() => setEditing(false)}
            onSubmit={(values) =>
              updateCustomer.mutate(
                { customerId: customer._id, data: values },
                {
                  onSuccess: (response) => {
                    toast.success(response.message);
                    setEditing(false);
                  },
                  onError: (error) => toast.error(error.message),
                },
              )
            }
            submitLabel="Save changes"
          />
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-semibold text-mainBlack">Invoices</h2>
        {invoices.length === 0 ? (
          <p className="rounded-3xl border border-dashed border-softGray/40 bg-white p-6 text-sm text-softGray">
            No invoices for this customer yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {invoices.map((invoice) => (
              <li key={invoice._id}>
                <ButtonLink
                  className="flex h-auto w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-soft bg-white px-4 py-3 text-left hover:bg-surface-subtle"
                  to={`/dashboard/invoices/${encodeURIComponent(invoice._id)}`}
                  variant="ghost"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold text-mainBlack">
                      {invoice.number}
                    </span>
                    <span className="block text-xs text-softGray">
                      {formatDate(invoice.createdAt)}
                      {invoice.dueDate
                        ? ` · due ${formatDate(invoice.dueDate)}`
                        : ""}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="text-right text-sm">
                      <span className="block font-semibold text-mainBlack">
                        {formatKobo(invoice.balanceKobo)}
                      </span>
                      <span className="block text-xs text-softGray">
                        of {formatKobo(invoice.totalKobo)}
                      </span>
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${STATUS_CLASSES[invoice.status] ?? ""}`}
                    >
                      {invoice.status}
                    </span>
                  </span>
                </ButtonLink>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal
        description="Their invoices stay on record. A customer with unpaid invoices cannot be removed."
        isOpen={confirmDelete}
        setIsOpen={setConfirmDelete}
        title={`Remove ${customer.name}?`}
      >
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          <Button
            onClick={() => setConfirmDelete(false)}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="bg-status-out text-white hover:bg-status-out/90"
            disabled={deleteCustomer.isPending}
            onClick={() =>
              deleteCustomer.mutate(customer._id, {
                onSuccess: (response) => {
                  toast.success(response.message);
                  navigate("/dashboard/customers");
                },
                onError: (error) => toast.error(error.message),
              })
            }
            type="button"
          >
            Remove customer
          </Button>
        </div>
      </Modal>
    </div>
  );
}
