import { useEffect, useMemo, useState } from "react";
import { Coins, Plus, ReceiptText, Search, Wallet } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import DataTable, {
  type DataTableColumn,
} from "@/components/ui/data-table";
import { FormSelect } from "@/components/ui/form-select";
import { Input } from "@/components/ui/input";
import { useInvoices } from "@/features/invoices/api";
import { formatDate, formatKobo } from "@/lib/utils";
import type { InvoiceStatus, InvoiceSummary } from "@/types";

const STATUS_CLASSES: Record<InvoiceStatus, string> = {
  draft: "bg-surface-subtle text-softGray",
  sent: "bg-status-low-bg text-status-low",
  partial: "bg-status-low-bg text-status-low",
  paid: "bg-status-healthy-bg text-status-healthy",
  void: "bg-surface-subtle text-softGray",
};

const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  sent: "Awaiting payment",
  partial: "Part paid",
  paid: "Paid",
  void: "Cancelled",
};

const STATUS_OPTIONS: Array<{ value: "" | InvoiceStatus; label: string }> = [
  { value: "", label: "All invoices" },
  { value: "sent", label: "Awaiting payment" },
  { value: "partial", label: "Part paid" },
  { value: "paid", label: "Paid" },
  { value: "void", label: "Cancelled" },
];

const STATUS_FILTER_OPTIONS = STATUS_OPTIONS.map((option) => ({
  name: option.label,
  id: option.value || "all",
}));

function InvoiceCard({ invoice }: { invoice: InvoiceSummary }) {
  return (
    <div className="space-y-3 rounded-2xl border border-border-soft bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-mainBlack">
            {invoice.number}
          </p>
          <p className="truncate text-xs text-softGray">
            {invoice.customer.name} · {formatDate(invoice.createdAt)}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_CLASSES[invoice.status]}`}
        >
          {STATUS_LABELS[invoice.status]}
        </span>
      </div>
      <div className="flex items-end justify-between border-t border-border-soft pt-2 text-sm">
        <span>
          <span className="block font-semibold text-mainBlack">
            {formatKobo(invoice.totalKobo)}
          </span>
          <span className="text-[0.7rem] text-softGray">total</span>
        </span>
        <span className="text-right">
          <span
            className={`block font-semibold ${
              invoice.balanceKobo > 0
                ? "text-status-low"
                : "text-status-healthy"
            }`}
          >
            {formatKobo(invoice.balanceKobo)}
          </span>
          <span className="text-[0.7rem] text-softGray">left</span>
        </span>
      </div>
    </div>
  );
}

export default function Invoices() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | InvoiceStatus>("");

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timeoutId);
  }, [searchInput]);

  const invoicesQuery = useInvoices({
    search,
    ...(status && { status }),
    page,
    limit: pageSize,
  });
  const invoices = invoicesQuery.data?.body.items ?? [];
  const summary = invoicesQuery.data?.body.summary;
  const pagination = invoicesQuery.data?.body.pagination;

  const columns = useMemo<DataTableColumn<InvoiceSummary>[]>(
    () => [
      {
        id: "invoice",
        header: "Invoice",
        cell: ({ row }) => (
          <div className="flex min-w-40 flex-col">
            <span className="truncate font-semibold text-mainBlack">
              {row.original.number}
            </span>
            <span className="truncate text-xs text-softGray">
              {row.original.customer.name}
            </span>
          </div>
        ),
      },
      {
        id: "date",
        header: "Date",
        cell: ({ row }) => (
          <span className="text-sm text-mainBlack">
            {formatDate(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "total",
        header: () => <span className="block text-right">Total</span>,
        cell: ({ row }) => (
          <span className="block text-right font-medium tabular-nums text-mainBlack">
            {formatKobo(row.original.totalKobo)}
          </span>
        ),
      },
      {
        id: "balance",
        header: () => <span className="block text-right">Balance</span>,
        cell: ({ row }) => (
          <span
            className={`block text-right font-semibold tabular-nums ${
              row.original.balanceKobo > 0
                ? "text-status-low"
                : "text-status-healthy"
            }`}
          >
            {formatKobo(row.original.balanceKobo)}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => (
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_CLASSES[row.original.status]}`}
          >
            {STATUS_LABELS[row.original.status]}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <div className="container mx-auto space-y-8 px-4 pb-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-softGray">Sell</p>
          <h1 className="text-xl font-semibold text-mainBlack lg:text-2xl">
            Invoices
          </h1>
        </div>
        <ButtonLink
          className="h-11 w-full rounded-full bg-mainGreen px-4 text-white hover:bg-mainGreen/90 sm:w-auto"
          to="/dashboard/invoices/new"
        >
          <Plus aria-hidden="true" />
          New invoice
        </ButtonLink>
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        <Card className="border-0 bg-brand-soft" size="sm">
          <CardHeader>
            <CardTitle className="text-xs font-medium text-softGray">
              Invoices
            </CardTitle>
            <CardAction>
              <span className="grid size-8 place-items-center rounded-full bg-white text-mainGreen">
                <ReceiptText aria-hidden="true" className="size-4" />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-mainBlack">
              {(summary?.invoiceCount ?? 0).toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-softGray">
              {summary?.openInvoices ?? 0} awaiting payment
            </p>
          </CardContent>
        </Card>
        <Card className="border-0 bg-brand-forest text-white" size="sm">
          <CardHeader>
            <CardTitle className="text-xs font-medium text-white/70">
              Billed
            </CardTitle>
            <CardAction>
              <span className="grid size-8 place-items-center rounded-full bg-white/15 text-white">
                <Coins aria-hidden="true" className="size-4" />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-status-low-bg">
              {formatKobo(summary?.totalBilledKobo ?? 0)}
            </p>
            <p className="mt-1 text-xs text-white/70">across all invoices</p>
          </CardContent>
        </Card>
        <Card className="border-0 bg-surface-warm" size="sm">
          <CardHeader>
            <CardTitle className="text-xs font-medium text-warm-ink/70">
              Collected
            </CardTitle>
            <CardAction>
              <span className="grid size-8 place-items-center rounded-full bg-white/70 text-warm-ink">
                <Wallet aria-hidden="true" className="size-4" />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-warm-ink">
              {formatKobo(summary?.totalCollectedKobo ?? 0)}
            </p>
            <p className="mt-1 text-xs text-warm-ink/70">confirmed payments</p>
          </CardContent>
        </Card>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <span className="sr-only">Search invoices</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-softGray"
          />
          <Input
            aria-label="Search invoices"
            className="h-11 rounded-xl border-border-soft bg-white pl-9"
            onChange={(event) => setSearchInput(event.currentTarget.value)}
            placeholder="Search by invoice number, customer, or phone"
            type="search"
            value={searchInput}
          />
        </div>
        <FormSelect
          className="h-11 w-full rounded-xl border-border-soft bg-white py-5 sm:w-56"
          onValueChange={(value) => {
            setStatus(value === "all" ? "" : (value as InvoiceStatus));
            setPage(1);
          }}
          options={STATUS_FILTER_OPTIONS}
          placeholder="All invoices"
          value={status || "all"}
        />
      </div>

      {invoicesQuery.isPending ? (
        <div aria-hidden="true" className="space-y-2">
          {Array.from({ length: 5 }, (_, index) => (
            <div
              className="h-16 animate-pulse rounded-2xl border border-border-soft bg-surface-subtle"
              key={index}
            />
          ))}
        </div>
      ) : invoicesQuery.isError ? (
        <p className="text-sm text-destructive" role="alert">
          Could not load your invoices. Refresh and try again.
        </p>
      ) : invoices.length === 0 ? (
        <section className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-softGray/40 bg-white px-6 py-14 text-center">
          <span className="grid size-14 place-items-center rounded-full bg-brand-soft text-mainGreen">
            <ReceiptText aria-hidden="true" className="size-6" />
          </span>
          <h2 className="mt-5 text-lg font-semibold text-mainBlack">
            {search || status ? "No invoices match" : "No invoices yet"}
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-softGray">
            Create a bill for a customer and share it on WhatsApp. They pay
            without an account.
          </p>
          <ButtonLink
            className="mt-6 h-11 rounded-full bg-mainGreen px-5 text-white hover:bg-mainGreen/90"
            to="/dashboard/invoices/new"
          >
            <Plus aria-hidden="true" />
            New invoice
          </ButtonLink>
        </section>
      ) : (
        <DataTable
          columns={columns}
          data={invoices}
          getRowHref={(invoice) =>
            `/dashboard/invoices/${encodeURIComponent(invoice._id)}`
          }
          getRowId={(invoice) => invoice._id}
          getRowLabel={(invoice) =>
            `${invoice.number} for ${invoice.customer.name}`
          }
          onPageChange={setPage}
          onPageSizeChange={(nextPageSize) => {
            setPageSize(nextPageSize);
            setPage(1);
          }}
          page={page}
          pageSize={pageSize}
          renderMobileCard={(invoice) => <InvoiceCard invoice={invoice} />}
          totalRows={pagination?.total ?? 0}
        />
      )}
    </div>
  );
}
