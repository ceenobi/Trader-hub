import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { RotateCcw, Webhook, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import DataTable, { type DataTableColumn } from "@/components/ui/data-table";
import EmptyState from "@/components/ui/empty-state";
import { FormSelect } from "@/components/ui/form-select";
import { Input } from "@/components/ui/input";
import {
  AdminErrorState,
  AdminRefreshButton,
  AdminTableSkeleton,
  AdminTenantSummary,
  FilterField,
  WebhookOutcomeBadge,
} from "@/features/admin/components";
import { useAdminQueryGuard, useAdminWebhookEvents } from "@/features/admin/api";
import SupportActionDialog from "@/features/admin/support-action-dialog";
import {
  DEFAULT_ADMIN_LIMIT,
  WEBHOOK_OUTCOMES,
  WEBHOOK_OUTCOME_LABELS,
  parseWebhookFilters,
  type AdminWebhookFilters,
} from "@/lib/admin";
import {
  canManageSupportActions,
  isWebhookEventRetryable,
  webhookRetryNote,
} from "@/lib/admin-support";
import { formatDateTime } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type { AdminWebhookEventItem } from "@/types";

const OUTCOME_OPTIONS = [
  { name: "All outcomes", id: "all" },
  ...WEBHOOK_OUTCOMES.map((outcome) => ({
    name: WEBHOOK_OUTCOME_LABELS[outcome],
    id: outcome,
  })),
];

const buildColumns = (
  canManage: boolean,
  onRetry: (item: AdminWebhookEventItem) => void,
): DataTableColumn<AdminWebhookEventItem>[] => [
  {
    id: "event",
    header: "Event",
    cell: ({ row }) => (
      <div className="flex min-w-48 max-w-72 flex-col">
        <span className="break-all font-mono text-caption font-semibold text-foreground">
          {row.original.eventType}
        </span>
        <span className="break-all text-caption text-muted-foreground">
          {row.original.reference
            ? `Ref ${row.original.reference}`
            : "No reference"}
        </span>
      </div>
    ),
  },
  {
    id: "outcome",
    header: "Outcome",
    cell: ({ row }) => <WebhookOutcomeBadge outcome={row.original.outcome} />,
  },
  {
    id: "business",
    header: "Business",
    cell: ({ row }) => (
      <AdminTenantSummary
        fallback="No business matched"
        tenant={row.original.tenant}
      />
    ),
  },
  {
    id: "when",
    header: () => <span className="block text-right">When</span>,
    cell: ({ row }) => (
      <span className="block whitespace-nowrap text-right text-caption text-muted-foreground">
        {formatDateTime(row.original.createdAt)}
      </span>
    ),
  },
  {
    id: "actions",
    header: "Action",
    cell: ({ row }) => {
      const item = row.original;
      if (isWebhookEventRetryable(item)) {
        if (!canManage) {
          return (
            <span className="text-caption text-muted-foreground">
              Super admin only
            </span>
          );
        }
        return (
          <Button
            className="h-11 rounded-full"
            onClick={() => onRetry(item)}
            type="button"
            variant="outline"
          >
            <RotateCcw aria-hidden="true" />
            Retry locally
          </Button>
        );
      }
      return (
        <span className="text-caption text-muted-foreground">
          {webhookRetryNote(item)}
        </span>
      );
    },
  },
];

function EventCard({
  item,
  canManage,
  onRetry,
}: {
  item: AdminWebhookEventItem;
  canManage: boolean;
  onRetry: (item: AdminWebhookEventItem) => void;
}) {
  return (
    <div className="space-y-2 rounded-2xl border border-border-soft bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 break-all font-mono text-caption font-semibold text-foreground">
          {item.eventType}
        </span>
        <WebhookOutcomeBadge outcome={item.outcome} />
      </div>
      <p className="break-all text-caption text-muted-foreground">
        {item.reference ? `Ref ${item.reference}` : "No reference"}
      </p>
      <div className="flex items-center justify-between gap-3">
        <AdminTenantSummary
          fallback="No business matched"
          tenant={item.tenant}
        />
        <span className="shrink-0 text-micro text-muted-foreground">
          {formatDateTime(item.createdAt)}
        </span>
      </div>
      {isWebhookEventRetryable(item) ? (
        canManage ? (
          <Button
            className="h-11 w-full rounded-full"
            onClick={() => onRetry(item)}
            type="button"
            variant="outline"
          >
            <RotateCcw aria-hidden="true" />
            Retry locally
          </Button>
        ) : (
          <p className="text-caption text-muted-foreground">
            Super admin only
          </p>
        )
      ) : (
        <p className="text-caption text-muted-foreground">
          {webhookRetryNote(item)}
        </p>
      )}
    </div>
  );
}

function TextFilter({
  id,
  label,
  placeholder,
  initial,
  onApply,
}: {
  id: string;
  label: string;
  placeholder: string;
  initial: string;
  onApply: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onApply(value.trim());
      }}
    >
      <FilterField className="min-w-0 flex-1" id={id} label={label}>
        <Input
          className="h-11 bg-background"
          id={id}
          onChange={(event) => setValue(event.currentTarget.value)}
          placeholder={placeholder}
          type="search"
          value={value}
        />
      </FilterField>
      <Button className="h-11 shrink-0 rounded-xl" type="submit" variant="outline">
        Apply
      </Button>
    </form>
  );
}

export default function WebhookEventsPanel({
  title,
  description,
  dedicatedHref,
}: {
  title?: string;
  description?: string;
  dedicatedHref?: string;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters: AdminWebhookFilters = parseWebhookFilters(searchParams);
  const eventsQuery = useAdminWebhookEvents(filters);
  const sessionQuery = useQuery(getSessionQuery());
  const canManage = canManageSupportActions(sessionQuery.data ?? null);
  const [retryEvent, setRetryEvent] = useState<AdminWebhookEventItem | null>(
    null,
  );
  useAdminQueryGuard(eventsQuery.error);
  const columns = useMemo(
    () => buildColumns(canManage, setRetryEvent),
    [canManage],
  );

  const data = eventsQuery.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const tenantName = items.find((item) => item.tenant)?.tenant?.name ?? null;

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const setDateParam = (key: "from" | "to", value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    const nextFrom = next.get("from");
    const nextTo = next.get("to");
    if (nextFrom && nextTo && nextFrom > nextTo) {
      next.delete(key === "from" ? "to" : "from");
    }
    next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const setLimit = (limit: number) => {
    const next = new URLSearchParams(searchParams);
    if (limit === DEFAULT_ADMIN_LIMIT) next.delete("limit");
    else next.set("limit", String(limit));
    next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const setPage = (page: number) => {
    const next = new URLSearchParams(searchParams);
    if (page <= 1) next.delete("page");
    else next.set("page", String(page));
    setSearchParams(next, { replace: true });
  };

  const hasFilters = Boolean(
    filters.outcome ||
      filters.eventType ||
      filters.tenantId ||
      filters.reference ||
      filters.from ||
      filters.to,
  );

  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    ["outcome", "eventType", "tenantId", "reference", "from", "to", "page"].forEach(
      (key) => next.delete(key),
    );
    setSearchParams(next, { replace: true });
  };

  const removeTenant = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("tenantId");
    next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const queryString = searchParams.toString();

  return (
    <section aria-label="Webhook delivery events" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          {title && (
            <h2 className="font-heading text-title font-bold tracking-tight text-foreground">
              {title}
            </h2>
          )}
          {description && (
            <p className="mt-0.5 text-caption leading-5 text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {dedicatedHref && (
            <ButtonLink
              className="h-11 rounded-full"
              to={`${dedicatedHref}${queryString ? `?${queryString}` : ""}`}
              variant="outline"
            >
              Open full event log
            </ButtonLink>
          )}
          <AdminRefreshButton
            loading={eventsQuery.isFetching}
            onClick={() => void eventsQuery.refetch()}
          />
        </div>
      </div>

      {filters.tenantId && (
        <div className="flex flex-col gap-2 rounded-2xl border border-border-soft bg-card p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-caption font-medium text-muted-foreground">
              Business scope
            </p>
            <p className="truncate text-body font-semibold text-foreground">
              {tenantName ?? `Business ${filters.tenantId}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ButtonLink
              className="h-11 rounded-full"
              to={`/admin/businesses/${encodeURIComponent(filters.tenantId)}`}
              variant="outline"
            >
              Open business
            </ButtonLink>
            <Button
              className="h-11 rounded-full"
              onClick={removeTenant}
              type="button"
              variant="ghost"
            >
              <X aria-hidden="true" />
              Remove business filter
            </Button>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-border-soft bg-card p-4 shadow-card sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6 xl:items-end">
          <FilterField className="xl:col-span-1" id="webhook-outcome" label="Outcome">
            <FormSelect
              id="webhook-outcome"
              options={OUTCOME_OPTIONS}
              value={filters.outcome ?? "all"}
              onValueChange={(value) =>
                setParam("outcome", !value || value === "all" ? "" : value)
              }
            />
          </FilterField>
          <div className="sm:col-span-1 xl:col-span-2">
            <TextFilter
              id="webhook-event-type"
              initial={filters.eventType ?? ""}
              key={`type:${filters.eventType ?? ""}`}
              label="Event type"
              onApply={(value) => setParam("eventType", value)}
              placeholder="e.g. charge.success"
            />
          </div>
          <div className="sm:col-span-2 xl:col-span-2">
            <TextFilter
              id="webhook-reference"
              initial={filters.reference ?? ""}
              key={`ref:${filters.reference ?? ""}`}
              label="Reference"
              onApply={(value) => setParam("reference", value)}
              placeholder="Payment reference"
            />
          </div>
          <FilterField id="webhook-from" label="From">
            <Input
              className="h-11 bg-background"
              id="webhook-from"
              max={filters.to || undefined}
              onChange={(event) => setDateParam("from", event.target.value)}
              type="date"
              value={filters.from ?? ""}
            />
          </FilterField>
          <FilterField id="webhook-to" label="To">
            <Input
              className="h-11 bg-background"
              id="webhook-to"
              min={filters.from || undefined}
              onChange={(event) => setDateParam("to", event.target.value)}
              type="date"
              value={filters.to ?? ""}
            />
          </FilterField>
        </div>
        {hasFilters && (
          <div className="mt-3">
            <Button
              className="h-11 rounded-xl"
              onClick={clearFilters}
              type="button"
              variant="ghost"
            >
              <X aria-hidden="true" />
              Clear all filters
            </Button>
          </div>
        )}
      </div>

      {eventsQuery.isPending ? (
        <AdminTableSkeleton label="Loading webhook events" rows={5} />
      ) : eventsQuery.isError ? (
        <AdminErrorState
          message={
            eventsQuery.error instanceof Error
              ? eventsQuery.error.message
              : "The webhook delivery log could not be loaded."
          }
          onRetry={() => void eventsQuery.refetch()}
          title="Could not load webhook events"
        />
      ) : items.length === 0 ? (
        <EmptyState
          action={
            hasFilters ? (
              <Button
                className="h-11 rounded-full"
                onClick={clearFilters}
                type="button"
                variant="outline"
              >
                Clear filters
              </Button>
            ) : undefined
          }
          description={
            hasFilters
              ? "No deliveries match these filters. Try a wider date range or a different outcome."
              : "Paystack webhook deliveries will appear here as they are received."
          }
          icon={Webhook}
          title="No webhook events found"
        />
      ) : (
        <DataTable
          columns={columns}
          data={items}
          getRowId={(item) => item.id}
          onPageChange={setPage}
          onPageSizeChange={setLimit}
          page={filters.page}
          pageSize={filters.limit}
          renderMobileCard={(item) => (
            <EventCard
              canManage={canManage}
              item={item}
              onRetry={setRetryEvent}
            />
          )}
          totalRows={total}
        />
      )}

      <p className="text-caption text-muted-foreground">
        Showing {items.length} of {total} delivery{" "}
        {total === 1 ? "record" : "records"}. No raw payloads, signatures or
        customer details are stored in this log. Failed charge.success
        deliveries with a reference can be replayed locally from the pending
        payment record - no provider API is called.
      </p>

      {canManage && retryEvent && (
        <SupportActionDialog
          context={
            <>
              <p className="break-all font-mono text-micro text-foreground">
                {retryEvent.id}
              </p>
              <p className="mt-1 break-all">
                {retryEvent.eventType}
                {retryEvent.reference
                  ? ` · Ref ${retryEvent.reference}`
                  : ""}{" "}
                · Replay uses only the pending local payment record; Paystack is
                not contacted.
              </p>
            </>
          }
          key={retryEvent.id}
          onClose={() => setRetryEvent(null)}
          target={{ action: "retry-webhook", eventId: retryEvent.id }}
        />
      )}
    </section>
  );
}
