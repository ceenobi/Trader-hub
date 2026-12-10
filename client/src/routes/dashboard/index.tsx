import { getTimeOfDay } from "@/lib/utils";
import type { IUser } from "@/types";
import { Check, ChevronRight, Plus } from "lucide-react";
import { Link, useOutletContext } from "react-router";
import { toast } from "sonner";

export default function Dashboard() {
  const { session } = useOutletContext() as {
    session: IUser;
  };

  return (
    <div className="container mx-auto px-4 pb-8">
      <h1 className="text-xl lg:text-3xl font-semibold text-mainBlack truncate">
        {getTimeOfDay()}, {session.name}
      </h1>
      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <section className="relative isolate col-span-full flex flex-col overflow-hidden rounded-3xl bg-brand-forest px-6 py-8 text-white sm:px-8 sm:py-9 lg:col-span-2 lg:px-10">
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute -right-20 -top-20 size-84 text-white/70"
            fill="none"
            viewBox="0 0 340 340"
          >
            <circle cx="170" cy="170" r="168" stroke="currentColor" />
            <circle
              cx="170"
              cy="170"
              r="120"
              stroke="currentColor"
              strokeOpacity=".65"
            />
            <circle
              cx="170"
              cy="170"
              r="72"
              stroke="currentColor"
              strokeOpacity=".45"
            />
          </svg>

          <div className="relative grid min-h-78 flex-1 grid-cols-1 items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(14rem,0.8fr)] md:gap-10">
            <div className="max-w-xl">
              <p className="text-sm font-medium text-white/95">Today’s sales</p>
              <p className="mt-2 text-5xl font-semibold tracking-tight sm:text-[3.25rem]">
                ₦0
              </p>
              <p className="mt-4 max-w-lg text-base leading-6 text-white/95">
                No sales yet. Send your first invoice on WhatsApp and watch the
                payment confirm itself.
              </p>

              <div className="mt-7 flex flex-col items-start gap-3 sm:flex-row sm:flex-wrap">
                <button
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-mainBlack transition-colors hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  onClick={() => toast.info("Invoice creation is coming soon.")}
                  type="button"
                >
                  <Plus aria-hidden="true" className="size-5" />
                  Create first invoice
                </button>
                <button
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-white/50 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  onClick={() =>
                    toast.info("The invoice walkthrough is coming soon.")
                  }
                  type="button"
                >
                  See how it works
                </button>
              </div>
            </div>

            <aside
              aria-label="Preview of your first invoice"
              className="mx-auto w-full max-w-60.5 rounded-3xl bg-surface-subtle p-5 text-mainBlack shadow-sm md:mx-0 md:ml-auto"
            >
              <p className="text-xs font-medium text-softGray">
                Preview · your first invoice
              </p>
              <p className="mt-2 text-base font-medium">
                Hello {session.name.split(" ")[0]},
              </p>
              <div aria-hidden="true" className="mt-3 space-y-2">
                <div className="h-2 w-11/12 rounded-full bg-border-soft" />
                <div className="h-2 w-2/3 rounded-full bg-border-soft" />
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-dashed border-border-soft pt-2">
                <span className="text-xs text-softGray">Total due</span>
                <span className="text-base font-semibold">₦85,000</span>
              </div>
              <div className="mt-3 flex min-h-11 items-center justify-center rounded-full bg-mainGreen text-sm font-semibold text-white">
                Pay Now
              </div>
            </aside>
          </div>
        </section>
        <section
          aria-labelledby="setup-progress-title"
          className="w-full max-w-96 justify-self-start rounded-[2rem] border border-border-soft bg-white px-5 py-6 shadow-[0_8px_24px_rgba(31,42,36,0.06)] sm:px-6"
        >
          <div className="flex items-center gap-4">
            <div
              aria-label="2 of 6 setup steps completed"
              className="grid size-15 shrink-0 place-items-center rounded-full"
              style={{
                background:
                  "conic-gradient(var(--color-brand-forest) 0deg 120deg, var(--color-border-soft) 120deg 360deg)",
              }}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={6}
              aria-valuenow={2}
            >
              <div className="grid size-12 place-items-center rounded-full bg-white text-sm font-semibold text-mainBlack">
                2/6
              </div>
            </div>

            <div className="min-w-0">
              <h2
                id="setup-progress-title"
                className="truncate text-[1.125rem] font-bold text-mainBlack"
              >
                Finish setting up
              </h2>
              <p className="mt-1 text-sm font-medium text-softGray">
                About 5 minutes to go
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-1">
            <div className="flex min-h-13 items-center gap-4">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-forest">
                <Check aria-hidden="true" className="size-4 text-white" strokeWidth={3} />
              </span>
              <span className="text-base font-medium text-softGray">
                Business details
              </span>
            </div>

            <div className="flex min-h-13 items-center gap-4">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-forest">
                <Check aria-hidden="true" className="size-4 text-white" strokeWidth={3} />
              </span>
              <span className="text-base font-medium text-softGray">
                First location
              </span>
            </div>

            <Link
              className="flex min-h-13 items-center gap-4 rounded-xl outline-none transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
              to="/onboarding?step=3"
            >
              <span className="size-7 shrink-0 rounded-full border-2 border-dashed border-softGray/60" />
              <span className="min-w-0 flex-1 text-base font-medium text-mainBlack">
                Add your products
              </span>
              <ChevronRight
                aria-hidden="true"
                className="mr-1 size-5 text-softGray/70"
              />
            </Link>

            {[
              "Add payout bank account",
              "Add your first customer",
              "Send your first invoice",
            ].map((label) => (
              <button
                key={label}
                className="flex min-h-13 w-full items-center gap-4 rounded-xl text-left outline-none transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
                onClick={() => toast.info(`${label}: coming soon.`)}
                type="button"
              >
                <span className="size-7 shrink-0 rounded-full border-2 border-dashed border-softGray/60" />
                <span className="min-w-0 flex-1 text-base font-medium text-mainBlack">
                  {label}
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="mr-1 size-5 text-softGray/70"
                />
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
