import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";

function BrandPanel() {
  return (
    <aside className="flex flex-col justify-between gap-10 bg-ink-950 p-6 text-chrome-text sm:p-10">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-lime text-lime-ink">
          <ShieldCheck aria-hidden="true" className="size-5" />
        </span>
        <div>
          <p className="font-heading text-lg font-bold leading-6 tracking-tight text-white">
            Ownashop
          </p>
          <p className="text-caption text-chrome-muted">Admin console</p>
        </div>
      </div>

      <div className="hidden max-w-md lg:block">
        <p className="text-caption font-semibold uppercase tracking-[0.14em] text-lime">
          Staff access
        </p>
        <h2 className="mt-3 font-heading text-display-lg font-bold leading-tight tracking-tight text-white">
          Support with a clear paper trail.
        </h2>
        <p className="mt-4 text-body-lg leading-7 text-chrome-text">
          Visibility into businesses, subscriptions, payments, operations and
          audit history. Super admins can change a business&apos;s standing or
          online-payments state. Every screen and change is recorded.
        </p>
      </div>

      <p className="hidden text-micro leading-5 text-chrome-muted lg:block">
        Authorised Ownashop staff only. Suspension and online-payment changes
        are restricted to super admins and recorded in the audit trail.
      </p>
    </aside>
  );
}

/** Split-screen shell shared by the admin login and recovery pages. */
export function AdminAuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-ink-950 lg:grid lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
      <BrandPanel />
      <main className="flex min-h-[calc(100svh-10rem)] items-center bg-background px-4 py-10 sm:px-8 lg:min-h-svh">
        <div className="mx-auto w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}
