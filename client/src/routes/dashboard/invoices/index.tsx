import { useEffect, useMemo, useState } from "react";
import {
  CircleCheck,
  Plus,
  ReceiptText,
  Search,
  Wallet,
} from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import DataTable, { type DataTableColumn } from "@/components/ui/data-table";
import { FormSelect } from "@/components/ui/form-select";
import { Input } from "@/components/ui/input";
import StatBlock from "@/components/ui/stat-block";
import { useInvoices } from "@/features/invoices/api";
import { INVOICE_STATUS_CLASSES, INVOICE_STATUS_LABELS } from "@/lib/status";
import { formatDate, formatKobo } from "@/lib/utils";
import type { InvoiceStatus, InvoiceSummary } from "@/types";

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
    <div className="space-y-3 rounded-2xl border border-border-soft bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-body font-semibold text-mainBlack">
            {invoice.number}
          </p>
          <p className="truncate text-caption text-ink-500">
            {invoice.customer.name} · {formatDate(invoice.createdAt)}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-micro font-medium ${INVOICE_STATUS_CLASSES[invoice.status]}`}
        >
          {INVOICE_STATUS_LABELS[invoice.status]}
        </span>
      </div>
      <div className="flex items-end justify-between border-t border-border-soft pt-3 text-body">
        <span>
          <span className="block font-semibold tabular-nums text-mainBlack">
            {formatKobo(invoice.totalKobo)}
          </span>
          <span className="text-micro text-ink-500">total</span>
        </span>
        <span className="text-right">
          <span
            className={`block font-semibold tabular-nums ${
              invoice.balanceKobo > 0
                ? "text-status-low"
                : "text-status-healthy"
            }`}
          >
            {formatKobo(invoice.balanceKobo)}
          </span>
          <span className="text-micro text-ink-500">left</span>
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
            <span className="truncate text-body font-semibold text-mainBlack">
              {row.original.number}
            </span>
            <span className="truncate text-caption text-ink-500">
              {row.original.customer.name}
            </span>
          </div>
        ),
      },
      {
        id: "date",
        header: "Date",
        cell: ({ row }) => (
          <span className="text-body text-mainBlack">
            {formatDate(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "total",
        header: () => <span className="block text-right">Total</span>,
        cell: ({ row }) => (
          <span className="block text-right text-body font-medium tabular-nums text-mainBlack">
            {formatKobo(row.original.totalKobo)}
          </span>
        ),
      },
      {
        id: "balance",
        header: () => <span className="block text-right">Balance</span>,
        cell: ({ row }) => (
          <span
            className={`block text-right text-body font-semibold tabular-nums ${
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
            className={`rounded-full px-2.5 py-1 text-micro font-medium ${INVOICE_STATUS_CLASSES[row.original.status]}`}
          >
            {INVOICE_STATUS_LABELS[row.original.status]}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
            Invoices
          </h1>
          <p className="mt-1 text-body text-softGray">
            Bills you’ve sent, and what is still owed on them.
          </p>
        </div>
        <ButtonLink
          className="h-11 w-full rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90 sm:w-auto"
          to="/dashboard/invoices/new"
        >
          <Plus aria-hidden="true" />
          New invoice
        </ButtonLink>
      </header>

      <section aria-label="Invoice summary" className="grid gap-4 sm:grid-cols-3">
        <StatBlock
          hint={`${summary?.openInvoices ?? 0} awaiting payment`}
          icon={ReceiptText}
          label="Invoices"
          tone="brand"
          value={(summary?.invoiceCount ?? 0).toLocaleString()}
        />
        <StatBlock
          hint="across all invoices"
          icon={Wallet}
          label="Billed"
          tone="warm"
          value={formatKobo(summary?.totalBilledKobo ?? 0)}
        />
        <StatBlock
          hint="confirmed payments"
          icon={CircleCheck}
          label="Collected"
          tone="healthy"
          value={formatKobo(summary?.totalCollectedKobo ?? 0)}
        />
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-softGray"
          />
          <Input
            aria-label="Search invoices"
            className="h-11 rounded-full pl-10"
            onChange={(event) => setSearchInput(event.currentTarget.value)}
            placeholder="Search by invoice number, customer, or phone"
            type="search"
            value={searchInput}
          />
        </div>
        <FormSelect
          className="h-11 w-full rounded-full sm:w-56"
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
        <p className="text-body text-destructive" role="alert">
          Could not load your invoices. Refresh and try again.
        </p>
      ) : invoices.length === 0 ? (
        <section className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-card px-6 py-14 text-center shadow-card">
          <span className="grid size-14 place-items-center rounded-2xl bg-lime text-lime-ink">
            <ReceiptText aria-hidden="true" className="size-6" />
          </span>
          <h2 className="mt-5 font-heading text-lg font-bold tracking-tight text-mainBlack">
            {search || status ? "No invoices match" : "No invoices yet"}
          </h2>
          <p className="mt-2 max-w-sm text-body leading-6 text-softGray">
            Create a bill for a customer and share it on WhatsApp. They pay
            without an account.
          </p>
          <ButtonLink
            className="mt-6 h-11 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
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
