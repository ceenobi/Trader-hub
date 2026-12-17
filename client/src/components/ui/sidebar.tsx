import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { NavBadge, NavBadgeDot } from "@/components/ui/nav-badge";
import { useNotifications } from "@/features/notifications/api";
import { badgeCountForPath } from "@/lib/notifications";
import { sideBarLinks, type SidebarLinkItem } from "@/lib/constants";
import type { BillingPlanId, CurrentSubscription, IUser } from "@/types";
import { cn } from "@/lib/utils";
import { ArrowUpRight, PanelRightClose } from "lucide-react";
import { Link, NavLink, useLocation } from "react-router";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface SidebarProps {
  isOpenSidebar: boolean;
  setIsOpenSidebar: (value: boolean) => void;
  toggleSidebar: () => void;
  session?: IUser;
  subscription?: CurrentSubscription;
}

const PLAN_LABELS: Record<BillingPlanId, string> = {
  monthly: "Monthly plan",
  "six-months": "6-month plan",
  annual: "Yearly plan",
};

function getDaysLeft(value?: string): number | null {
  if (!value) return null;
  const end = new Date(value).getTime();
  if (Number.isNaN(end)) return null;
  return Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
}

function getTrialSummary(subscription?: CurrentSubscription): string {
  switch (subscription?.status) {
    case "trialing": {
      const days = getDaysLeft(subscription.trialEndsAt);
      if (days === null) return "Trial in progress";
      if (days === 0) return "Trial ends today";
      return `${days} ${days === 1 ? "day" : "days"} left on trial`;
    }
    case "past_due":
      return "Payment due";
    case "expired":
      return "Trial ended";
    case "active":
      return "Plan active";
    default:
      return "No active trial";
  }
}

export default function SidebarPanel({
  isOpenSidebar,
  toggleSidebar,
  session,
  subscription,
}: SidebarProps) {
  const planLabel = subscription?.planId
    ? PLAN_LABELS[subscription.planId]
    : "No plan selected";
  // Cost and margin reports are owner/manager only; don't offer the link to staff.
  const visibleGroups = sideBarLinks.map((group) => ({
    ...group,
    children: group.children.filter(
      (child) =>
        child.href !== "/dashboard/reports" || session?.tenantRole !== "staff",
    ),
  }));
  const { pathname } = useLocation();
  const navRef = useRef<HTMLDivElement>(null);

  // Keep the active item visible when the link list is taller than the
  // viewport (the plan card stays pinned below it).
  useEffect(() => {
    navRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [pathname]);

  return (
    <aside
      className={cn(
        "fixed top-0 z-30 hidden h-svh flex-col overflow-hidden border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-300 ease-in-out lg:flex",
        isOpenSidebar ? "w-50 px-2.5" : "w-12",
      )}
    >
      <div
        className={cn(
          "flex shrink-0 items-center py-3",
          isOpenSidebar ? "justify-between px-1" : "flex-col gap-2",
        )}
      >
        {isOpenSidebar ? (
          <Link
            aria-label="Ownashop dashboard"
            className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            to="/"
          >
            <img
              alt="Ownashop"
              className="h-7 w-auto brightness-0 invert"
              src="/logo-green.svg"
            />
          </Link>
        ) : (
          <Link
            aria-label="Ownashop dashboard"
            className="grid size-9 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            to="/"
          >
            <img
              alt="Ownashop"
              className="size-7 w-auto brightness-0 invert"
              src="/logo-only.svg"
            />
          </Link>
        )}
        <Button
          aria-label={isOpenSidebar ? "Collapse sidebar" : "Expand sidebar"}
          className={cn(
            "size-9 shrink-0 rounded-lg text-sidebar-foreground/70 hover:bg-white/10 hover:text-white focus-visible:ring-sidebar-ring",
            !isOpenSidebar && "rotate-180",
          )}
          onClick={toggleSidebar}
          size="icon"
          variant="ghost"
        >
          <PanelRightClose aria-hidden="true" className="size-4.5" />
        </Button>
      </div>

      <div
        className="min-h-0 flex-1 space-y-1 overflow-x-hidden overflow-y-auto py-2"
        ref={navRef}
      >
        {visibleGroups.map((item, index) => (
          <div
            className={cn(
              "flex flex-col",
              index > 0 && "mt-2 border-t border-white/[0.06] pt-2",
            )}
            key={item.id}
          >
            {item.title &&
              (isOpenSidebar ? (
                <p className="px-2.5 pb-1 pt-2 text-micro font-semibold uppercase tracking-[0.14em] text-chrome-muted">
                  {item.title}
                </p>
              ) : (
                <span aria-hidden="true" className="sr-only">
                  {item.title}
                </span>
              ))}
            {item.children.map((child) => (
              <SidebarLink
                key={child.name}
                item={child}
                isOpenSidebar={isOpenSidebar}
              />
            ))}
          </div>
        ))}
      </div>

      {isOpenSidebar && (
        <div className="shrink-0 border-t border-white/[0.07] py-3">
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-lime"
              />
              <p className="truncate text-xs font-semibold text-white">
                {planLabel}
              </p>
            </div>
            <p className="mt-1 text-micro font-medium text-chrome-muted">
              {getTrialSummary(subscription)}
            </p>
            <Link
              className="mt-3 inline-flex min-h-11 items-center gap-1 rounded-full text-micro font-semibold text-lime underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              to="/dashboard/settings/billing"
            >
              Manage plan
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </div>
      )}
    </aside>
  );
}

function SidebarLink({
  item,
  isOpenSidebar,
}: {
  item: SidebarLinkItem;
  isOpenSidebar: boolean;
}) {
  const notificationsQuery = useNotifications();
  const badgeCount = badgeCountForPath(
    item.href,
    notificationsQuery.data?.body ?? [],
  );

  return (
    <Tooltip>
      <TooltipTrigger className="w-full">
        <NavLink
          aria-label={
            !isOpenSidebar
              ? `${item.name}${badgeCount > 0 ? `, ${badgeCount} pending` : ""}`
              : undefined
          }
          to={item.href}
          className={({ isActive }) =>
            cn(
              "relative flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
              isActive
                ? "bg-white/[0.07] text-lime before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-lime"
                : "text-sidebar-foreground/80 hover:bg-white/[0.05] hover:text-white",
              !isOpenSidebar && "justify-center px-0",
            )
          }
          end={item.href === "/dashboard"}
          prefetch="intent"
        >
          <span className="relative flex min-w-0 items-center gap-2.5">
            {item.icon && (
              <item.icon aria-hidden="true" className="size-4.5 shrink-0" />
            )}
            {!isOpenSidebar && <NavBadgeDot count={badgeCount} />}
            <span className={cn("truncate", isOpenSidebar ? "block" : "hidden")}>
              {item.name}
            </span>
          </span>
          {isOpenSidebar && <NavBadge className="ml-auto" count={badgeCount} />}
        </NavLink>
      </TooltipTrigger>
      {!isOpenSidebar && (
        <TooltipContent side="right">
          <p className="text-xs">{item.name}</p>
        </TooltipContent>
      )}
    </Tooltip>
  );
}
