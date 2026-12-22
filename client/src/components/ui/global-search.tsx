import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Compass,
  Loader2,
  Package,
  ReceiptText,
  Search,
  Users,
} from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sideBarLinks } from "@/lib/constants";
import { getCustomersQuery } from "@/features/customers/api";
import { getProductsQuery } from "@/features/products/api";
import { getInvoicesQuery } from "@/features/invoices/api";
import {
  buildSearchGroups,
  filterPages,
  flattenResults,
  navPages,
  type SearchResultGroup,
} from "@/lib/global-search";
import { cn } from "@/lib/utils";
import type { TenantRole } from "@/types";

const RESULT_LIMIT = 5;

/** Hint matches the binding: Cmd on Apple platforms, Ctrl everywhere else. */
const shortcutLabel = (): string =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent)
    ? "⌘K"
    : "Ctrl K";

/** Waits for typing to pause before hitting three list endpoints. */
const useDebouncedValue = (value: string, delay: number): string => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
};

const groupIcon = (groupId: SearchResultGroup["id"]) => {
  switch (groupId) {
    case "customers":
      return <Users aria-hidden="true" className="size-4" />;
    case "products":
      return <Package aria-hidden="true" className="size-4" />;
    case "invoices":
      return <ReceiptText aria-hidden="true" className="size-4" />;
    default:
      return <Compass aria-hidden="true" className="size-4" />;
  }
};

const Kbd = ({ children }: { children: React.ReactNode }) => (
  <kbd className="rounded-md border border-border-soft bg-surface-subtle px-1.5 py-0.5 font-sans text-micro font-medium text-softGray">
    {children}
  </kbd>
);

/**
 * Cross-entity "jump to" search: customers, products and invoices through the
 * existing scoped list endpoints, plus every page in the sidebar. Location
 * access is enforced by the API, so a scoped member only searches their own
 * locations.
 */
export default function GlobalSearch({
  tenantRole,
}: {
  tenantRole?: TenantRole;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const debouncedQuery = useDebouncedValue(query.trim(), 250);
  const searchEnabled = open && debouncedQuery.length >= 2;

  // Previous results stay visible while the next search loads, so a slow
  // connection never blanks the list mid-typing.
  const customersQuery = useQuery({
    ...getCustomersQuery({ search: debouncedQuery, limit: RESULT_LIMIT }),
    enabled: searchEnabled,
    placeholderData: keepPreviousData,
  });
  const productsQuery = useQuery({
    ...getProductsQuery({ search: debouncedQuery, limit: RESULT_LIMIT }),
    enabled: searchEnabled,
    placeholderData: keepPreviousData,
  });
  const invoicesQuery = useQuery({
    ...getInvoicesQuery({ search: debouncedQuery, limit: RESULT_LIMIT }),
    enabled: searchEnabled,
    placeholderData: keepPreviousData,
  });

  const pages = useMemo(
    () => filterPages(navPages(sideBarLinks, tenantRole), query),
    [query, tenantRole],
  );
  // Entity rows only belong to a query of 2+ characters. This also hides a
  // previous query's rows during the debounce after the user deletes text.
  const showEntities = debouncedQuery.length >= 2;
  const groups = useMemo(
    () =>
      buildSearchGroups({
        customers: showEntities
          ? (customersQuery.data?.body.items ?? [])
          : [],
        products: showEntities ? (productsQuery.data?.body.items ?? []) : [],
        invoices: showEntities ? (invoicesQuery.data?.body.items ?? []) : [],
        pages,
      }),
    [
      showEntities,
      customersQuery.data,
      productsQuery.data,
      invoicesQuery.data,
      pages,
    ],
  );
  const items = useMemo(() => flattenResults(groups), [groups]);

  const searching =
    searchEnabled &&
    (customersQuery.isFetching ||
      productsQuery.isFetching ||
      invoicesQuery.isFetching);
  const searchFailed =
    searchEnabled &&
    !searching &&
    (customersQuery.isError ||
      productsQuery.isError ||
      invoicesQuery.isError);

  // Cmd/Ctrl+K opens the palette from anywhere in the app.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // A new query starts a new list, so the highlight returns to the top. This
  // is adjusted during render (React's recommended pattern) rather than in an
  // effect, which would cause a cascading render.
  const [activeQuery, setActiveQuery] = useState("");
  if (activeQuery !== debouncedQuery) {
    setActiveQuery(debouncedQuery);
    setActiveIndex(0);
  }

  // Keep the highlighted row visible while arrowing through a long list.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    setActiveIndex(0);
    if (!next) setQuery("");
  };

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    navigate(href);
  };

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (items.length > 0) setActiveIndex((index) => (index + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length > 0) {
        setActiveIndex((index) => (index - 1 + items.length) % items.length);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = items[activeIndex];
      if (item) go(item.href);
    }
  };

  return (
    <>
      <Button
        className="hidden h-11 w-52 justify-start gap-2 rounded-full border-border-soft bg-card px-4 text-caption font-normal text-softGray lg:flex"
        onClick={() => setOpen(true)}
        type="button"
        variant="outline"
      >
        <Search aria-hidden="true" className="size-4" />
        <span className="flex-1 text-left">Search…</span>
        <Kbd>{shortcutLabel()}</Kbd>
      </Button>
      <Button
        aria-label="Search"
        className="size-11 rounded-full border-border-soft bg-card lg:hidden"
        onClick={() => setOpen(true)}
        type="button"
        variant="outline"
      >
        <Search aria-hidden="true" />
      </Button>

      <Dialog onOpenChange={onOpenChange} open={open}>
        <DialogContent
          className="top-4 translate-y-0 gap-0 overflow-hidden rounded-2xl p-0 sm:top-[12%] sm:max-w-xl"
          showCloseButton={false}
        >
          <div className="flex items-center gap-3 border-b border-border-soft px-4">
            <Search aria-hidden="true" className="size-4 shrink-0 text-softGray" />
            <Input
              aria-activedescendant={
                items[activeIndex]
                  ? `global-search-option-${activeIndex}`
                  : undefined
              }
              aria-autocomplete="list"
              aria-controls="global-search-results"
              aria-expanded={open}
              aria-haspopup="listbox"
              aria-label="Search"
              autoFocus
              className="h-12 rounded-none border-0 bg-transparent px-0 text-body placeholder:text-ink-300 focus-visible:border-0 focus-visible:ring-0"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder="Search customers, products, invoices…"
              role="combobox"
              value={query}
            />
            <span className="hidden shrink-0 sm:block">
              <Kbd>Esc</Kbd>
            </span>
          </div>

          <div
            aria-label="Search results"
            className="max-h-[min(60vh,420px)] overflow-y-auto p-2"
            id="global-search-results"
            ref={listRef}
            role="listbox"
          >
            {groups.map((group) => (
              <div key={group.id}>
                <p className="px-3 pb-1 pt-3 text-micro font-semibold uppercase tracking-wide text-softGray">
                  {group.label}
                </p>
                {group.items.map((item) => {
                  const index = items.findIndex((entry) => entry.id === item.id);
                  const active = index === activeIndex;
                  return (
                    <button
                      aria-selected={active}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors",
                        active
                          ? "bg-accent text-foreground"
                          : "text-ink-700 hover:bg-surface-subtle",
                      )}
                      data-index={index}
                      id={`global-search-option-${index}`}
                      key={item.id}
                      onClick={() => go(item.href)}
                      onMouseEnter={() => setActiveIndex(index)}
                      role="option"
                      type="button"
                    >
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-lime-soft text-ink-950">
                        {groupIcon(group.id)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body font-semibold">
                          {item.label}
                        </span>
                        {item.detail && (
                          <span className="block truncate text-micro text-softGray">
                            {item.detail}
                          </span>
                        )}
                      </span>
                      <ArrowUpRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-ink-300"
                      />
                    </button>
                  );
                })}
              </div>
            ))}

            {searching && (
              <p className="flex items-center gap-2 px-3 py-4 text-caption text-softGray">
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Searching…
              </p>
            )}

            {searchFailed && (
              <p className="px-3 py-4 text-caption text-status-out">
                Some results could not load. Try again in a moment.
              </p>
            )}

            {items.length === 0 && !searching && (
              <div className="px-3 py-10 text-center">
                <p className="text-body font-semibold text-mainBlack">
                  {query.trim() ? `No matches for “${query.trim()}”` : "Nothing to show yet"}
                </p>
                <p className="mt-1 text-caption text-softGray">
                  {searchEnabled
                    ? "Try a customer phone number, product name, or invoice number."
                    : "Keep typing to search customers, products and invoices."}
                </p>
              </div>
            )}
          </div>

          <p aria-live="polite" className="sr-only">
            {searching ? "Searching" : `${items.length} results`}
          </p>

          <div className="hidden items-center gap-4 border-t border-border-soft px-4 py-2 text-micro text-softGray sm:flex">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> to navigate
            </span>
            <span className="flex items-center gap-1">
              <Kbd>↵</Kbd> to open
            </span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
