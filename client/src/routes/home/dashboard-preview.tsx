import { ArrowUpRight, Bell, Search } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A coded preview of the real dashboard, built from the same tokens and
 * primitives as the app rather than a screenshot.
 *
 * It is deliberately static and labelled as a preview: no fabricated live data
 * is fetched, and the whole block is one image to assistive tech so a screen
 * reader hears "preview of the Ownashop dashboard" instead of reading out fake
 * customer names and naira amounts one by one.
 */

const invoices = [
  {
    initials: "ES",
    name: "Emeka Stores",
    meta: "INV-0142 · 3:58pm",
    item: "Super Wax × 8",
    amount: "₦85,000",
    status: "Paid",
    tone: "healthy",
  },
  {
    initials: "MT",
    name: "Mama Tunde",
    meta: "INV-0141 · 2:15pm",
    item: "Hollandis × 5",
    amount: "₦42,500",
    status: "Part-paid",
    tone: "low",
  },
  {
    initials: "BT",
    name: "Bisi Textiles",
    meta: "INV-0140 · 11:20am",
    item: "Swiss Voile × 12",
    amount: "₦120,000",
    status: "Owing",
    tone: "out",
  },
] as const;

const statusTone = {
  healthy: "bg-status-healthy-bg text-status-healthy",
  low: "bg-status-low-bg text-status-low",
  out: "bg-status-out-bg text-status-out",
} as const;

const stock = [
  { name: "Super Wax Ankara", place: "15 bundles · Balogun Stall 3", note: "2 days left", tone: "out" },
  { name: "Hollandis Wax Print", place: "9 bundles · Balogun Stall 3", note: "4 days left", tone: "low" },
  { name: "Swiss Voile Lace", place: "64 yards · Maza Maza", note: "Healthy", tone: "healthy" },
] as const;

const stockBar = {
  healthy: "bg-status-healthy",
  low: "bg-status-low",
  out: "bg-status-out",
} as const;

/** Sales for the last seven days, as a share of the best day. */
const week = [
  { day: "Wed", value: 45 },
  { day: "Thu", value: 62 },
  { day: "Fri", value: 38 },
  { day: "Sat", value: 100 },
  { day: "Sun", value: 52 },
  { day: "Mon", value: 70 },
  { day: "Today", value: 66 },
];

export function DashboardPreview() {
  return (
    <div
      role="img"
      aria-label="Preview of the Ownashop dashboard: today's sales, money owed by customers, a seven-day sales chart, recent invoices and a stock watch list."
      className="overflow-hidden rounded-2xl border border-border-soft bg-card shadow-card"
    >
      <div aria-hidden="true">
        {/* Window chrome */}
        <div className="flex items-center justify-between gap-3 border-b border-border-soft bg-surface-subtle px-4 py-3">
          <div className="flex items-center gap-2">
            <img
              src="/logo-green.svg"
              alt=""
              className="h-6 w-auto dark:brightness-0 dark:invert"
            />
            <span className="font-heading text-sm font-semibold text-mainBlack">
              Ownashop
            </span>
          </div>
          <div className="hidden min-w-0 flex-1 items-center gap-2 rounded-xl border border-border-soft bg-card px-3 py-1.5 text-micro text-softGray sm:flex sm:max-w-64">
            <Search className="size-3.5" />
            <span className="truncate">Search invoice, customer or product</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="relative rounded-full border border-border-soft bg-card p-1.5 text-softGray">
              <Bell className="size-3.5" />
              <span className="absolute right-1 top-1 size-1.5 rounded-full bg-primary" />
            </span>
            <span className="grid size-7 place-items-center rounded-full bg-brand-forest text-micro font-semibold text-white">
              AO
            </span>
          </div>
        </div>

        <div className="grid gap-3 p-3 sm:p-4 lg:grid-cols-[1.55fr_1fr]">
          {/* Main column */}
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="font-heading text-title font-semibold text-mainBlack">
                  Good afternoon, Adaeze
                </p>
                <p className="text-micro text-softGray">
                  Balogun · Tuesday 15 December
                </p>
              </div>
              <div className="flex items-center gap-0.5 rounded-full border border-border-soft bg-surface-subtle p-0.5 text-micro">
                {["Today", "Week", "Month"].map((tab, index) => (
                  <span
                    key={tab}
                    className={cn(
                      "rounded-full px-2.5 py-1",
                      index === 0
                        ? "bg-primary text-primary-foreground"
                        : "text-softGray",
                    )}
                  >
                    {tab}
                  </span>
                ))}
              </div>
            </div>

            {/* Sales */}
            <div className="rounded-2xl border border-border-soft bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-micro font-medium text-softGray">
                    Today&rsquo;s sales
                  </p>
                  <p className="mt-1 font-heading text-display font-semibold tabular-nums text-mainBlack">
                    ₦486,500
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-status-healthy-bg px-2 py-0.5 text-micro font-medium text-status-healthy">
                    <ArrowUpRight className="size-3" />
                    12% vs last Tue
                  </p>
                </div>
                <p className="text-right text-micro text-softGray">
                  14 invoices
                  <br />
                  11 paid · 3 waiting
                </p>
              </div>

              {/* Seven-day chart */}
              <div className="mt-4">
                <div className="flex h-24 items-end gap-1.5">
                  {week.map((bar) => (
                    <div
                      key={bar.day}
                      className={cn(
                        "flex-1 rounded-t-sm",
                        bar.value === 100 ? "bg-primary" : "bg-mainGreen/25",
                      )}
                      style={{ height: `${bar.value}%` }}
                    />
                  ))}
                </div>
                <div className="mt-1.5 flex gap-1.5 text-micro text-softGray">
                  {week.map((bar) => (
                    <span key={bar.day} className="flex-1 text-center">
                      {bar.day}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Recent invoices */}
            <div className="rounded-2xl border border-border-soft bg-card">
              <div className="flex items-center justify-between px-4 pb-2 pt-3">
                <p className="font-heading text-title font-semibold text-mainBlack">
                  Recent invoices
                </p>
                <span className="text-micro font-medium text-mainGreen">
                  View all
                </span>
              </div>
              <div className="divide-y divide-border-soft border-t border-border-soft">
                {invoices.map((invoice) => (
                  <div
                    key={invoice.meta}
                    className="flex items-center gap-2.5 px-4 py-2.5"
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-subtle text-micro font-semibold text-mainBlack">
                      {invoice.initials}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-caption font-medium text-mainBlack">
                        {invoice.name}
                      </span>
                      <span className="block truncate text-micro text-softGray">
                        {invoice.meta}
                      </span>
                    </span>
                    <span className="hidden truncate text-micro text-softGray sm:block sm:w-28">
                      {invoice.item}
                    </span>
                    <span className="w-16 text-right text-caption font-medium tabular-nums text-mainBlack">
                      {invoice.amount}
                    </span>
                    <span
                      className={cn(
                        "w-16 rounded-full px-1.5 py-0.5 text-center text-micro font-medium",
                        statusTone[invoice.tone],
                      )}
                    >
                      {invoice.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Side column */}
          <div className="min-w-0 space-y-3">
            <div className="rounded-2xl border border-border-soft bg-brand-forest p-4 text-white">
              <p className="text-micro font-medium text-white/70">
                Money owed to you
              </p>
              <p className="mt-1 font-heading text-heading font-semibold tabular-nums">
                ₦1,240,000
              </p>
              <div className="mt-3 flex items-center gap-2">
                <div className="flex -space-x-1.5">
                  {["BT", "MT", "+6"].map((initials) => (
                    <span
                      key={initials}
                      className="grid size-6 place-items-center rounded-full border border-brand-forest bg-white/15 text-micro font-semibold"
                    >
                      {initials}
                    </span>
                  ))}
                </div>
                <span className="text-micro text-white/70">8 customers owing</span>
              </div>
            </div>

            <div className="rounded-2xl border border-border-soft bg-card p-4">
              <div className="flex items-center justify-between">
                <p className="text-micro font-medium text-softGray">Paid today</p>
                <span className="font-heading text-title font-semibold tabular-nums text-mainBlack">
                  79%
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-subtle">
                <div className="h-full w-[79%] rounded-full bg-primary" />
              </div>
              <p className="mt-2 text-micro leading-4 text-softGray">
                11 of 14 invoices cleared. 3 still waiting for transfer.
              </p>
            </div>

            <div className="rounded-2xl border border-border-soft bg-card">
              <div className="flex items-center justify-between px-4 pb-1 pt-3">
                <p className="font-heading text-title font-semibold text-mainBlack">
                  Stock watch
                </p>
                <span className="text-micro font-medium text-mainGreen">
                  All stock
                </span>
              </div>
              <div className="divide-y divide-border-soft">
                {stock.map((row) => (
                  <div key={row.name} className="flex gap-3 px-4 py-2.5">
                    <span
                      className={cn(
                        "mt-0.5 w-0.5 shrink-0 rounded-full",
                        stockBar[row.tone],
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-caption font-medium text-mainBlack">
                          {row.name}
                        </p>
                        <p className="shrink-0 text-micro text-softGray">
                          {row.note}
                        </p>
                      </div>
                      <p className="truncate text-micro text-softGray">
                        {row.place}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="border-t border-border-soft px-4 py-2.5 text-micro font-medium text-mainGreen">
                Move stock from warehouse
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
