import { cn } from "@/lib/utils";
import { useEffect, useRef } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { getTenantSummaryQuery } from "@/features/tenant/api";
import type { CurrentSubscriptionResponse } from "@/types";

const settingsRoutes = [
  {
    path: "/dashboard/settings",
    name: "Business Profile",
  },
  {
    path: "/dashboard/settings/billing",
    name: "Billing",
  },
  {
    path: "/dashboard/settings/payment-methods",
    name: "Payment Methods",
  },
  {
    path: "/dashboard/settings/verification",
    name: "Identity verification",
  },
  {
    path: "/dashboard/settings/account",
    name: "Account and security",
  },
  {
    path: "/dashboard/settings/audit",
    name: "Activity log",
  },
];

const matchesPath = (href: string, pathname: string): boolean =>
  pathname === href || pathname.startsWith(`${href}/`);

export default function SettingsLayout() {
  const { pathname } = useLocation();
  const navRef = useRef<HTMLElement>(null);
  const subscriptionQuery = useQuery({
    queryKey: ["subscription-current"],
    queryFn: () =>
      api.get<CurrentSubscriptionResponse["body"]>("/subscriptions/current"),
  });
  const subscriptionStatus = subscriptionQuery.data?.body.status;
  const billingNeedsAttention =
    !!subscriptionStatus &&
    ["none", "pending", "past_due", "expired"].includes(subscriptionStatus);
  const tenantQuery = useQuery({
    ...getTenantSummaryQuery(),
    enabled: pathname.startsWith("/dashboard/settings"),
  });
  const verificationNeedsAttention = Boolean(
    tenantQuery.data?.body.verificationTier === 0 &&
      tenantQuery.data.body.onlineCollectionsWarning,
  );

  // The most specific match wins: /dashboard/settings/billing must not also
  // activate the /dashboard/settings entry.
  const activeRoute = [...settingsRoutes]
    .sort((left, right) => right.path.length - left.path.length)
    .find((route) => matchesPath(route.path, pathname));

  // Keep the active pill visible when the row overflows on a small screen.
  useEffect(() => {
    navRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname]);

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
            {activeRoute?.name ?? "Business Profile"}
          </h1>
        </div>
      </header>

      <div className="md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:items-start md:gap-6">
        <nav
          aria-label="Settings sections"
          className="sticky top-16 z-20 -mx-4 border-b border-border-soft bg-background/95 px-4 backdrop-blur md:top-20 md:mx-0 md:border-0 md:bg-transparent md:px-0 md:backdrop-blur-none md:self-start"
          ref={navRef}
        >
          <div className="overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden md:overflow-visible">
            <ul className="flex min-w-full items-center gap-1 md:flex-col md:items-stretch md:gap-0.5">
              {settingsRoutes.map((route) => {
                const attention =
                  (route.path === "/dashboard/settings/billing" &&
                    billingNeedsAttention) ||
                  (route.path === "/dashboard/settings/verification" &&
                    verificationNeedsAttention);
                return (
                  <li className="shrink-0" key={route.path}>
                    <NavLink
                      className={({ isActive }) =>
                        cn(
                          "-mb-px flex h-11 items-center justify-center border-b-2 px-3 text-body font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mainGreen focus-visible:ring-offset-2 md:mb-0 md:h-10 md:justify-start md:rounded-r-lg md:border-b-0 md:border-l-2 md:px-3",
                          isActive
                            ? "border-mainGreen text-mainBlack md:bg-surface-subtle"
                            : "border-transparent text-ink-500 hover:border-border-soft hover:text-mainBlack md:hover:bg-surface-subtle/60",
                        )
                      }
                      end
                      to={route.path}
                    >
                      {route.name}
                      {attention && (
                        <>
                          <span
                            aria-hidden="true"
                            className="ml-2 size-1.5 shrink-0 rounded-full bg-status-low"
                          />
                          <span className="sr-only"> (needs attention)</span>
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>

        <div className="min-w-0 pt-5 md:pt-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
