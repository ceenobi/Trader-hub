import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { NavBadge, NavBadgeDot } from "@/components/ui/nav-badge";
import { useNotifications } from "@/features/notifications/api";
import { badgeCountForPath } from "@/lib/notifications";
import { sideBarLinks, type SidebarLinkItem } from "@/lib/constants";
import type { BillingPlanId, CurrentSubscription, IUser } from "@/types";
import { cn } from "@/lib/utils";
import { PanelRightClose } from "lucide-react";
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
      if (days === 0) return "Trial ended";
      return `${days} ${days === 1 ? "day" : "days"} left`;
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
        `hidden lg:flex flex-col border-r border-border-soft bg-card top-0 fixed z-30 transition-[width] duration-300 ease-in-out h-svh overflow-hidden`,
        isOpenSidebar ? "lg:w-50 px-2" : "lg:w-12",
      )}
    >
      <div
        className={cn(
          "flex shrink-0 items-center py-2",
          isOpenSidebar ? "justify-between px-2" : "justify-center",
        )}
      >
        {isOpenSidebar && (
          <Link aria-label="Ownashop dashboard" to="/dashboard">
            <img alt="Ownashop" className="h-8 w-auto dark:brightness-0 dark:invert" src="/logo-green.svg" />
          </Link>
        )}
        <Button
          aria-label={isOpenSidebar ? "Collapse sidebar" : "Expand sidebar"}
          className="size-11 shrink-0 rounded-xl"
          onClick={toggleSidebar}
          size="icon"
          variant="ghost"
        >
          <PanelRightClose aria-hidden="true" />
        </Button>
      </div>
      <div
        className="flex-1 min-h-0 space-y-2 overflow-x-hidden overflow-y-auto py-2"
        ref={navRef}
      >
        {visibleGroups.map((item) => (
          <div key={item.id} className="flex flex-col px-1 flex-1">
            {item.title && isOpenSidebar && (
              <p className="font-medium text-softGray px-1 py-2 text-xs capitalize tracking-wider">
                {item.title}
              </p>
            )}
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
        <div className="shrink-0 border-t border-border-soft py-3">
          <div className="flex flex-col gap-2 rounded-2xl bg-surface-warm p-4">
            <p className="text-sm font-semibold text-warm-ink">{planLabel}</p>
            <p className="text-xs font-medium text-warm-ink/80">
              {getTrialSummary(subscription)}
            </p>
            <div
              aria-hidden="true"
              className="h-1 w-full rounded-full bg-status-low"
            />
            <Link
              className="text-xs font-medium text-warm-ink underline underline-offset-2 hover:text-mainBlack focus-visible:rounded focus-visible:ring-2 focus-visible:ring-mainGreen"
              to="/dashboard/settings/billing"
            >
              Manage plan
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
              "flex min-h-11 w-full items-center gap-2 rounded-xl p-2 text-body capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mainGreen",
              isActive
                ? "bg-brand-soft font-medium text-brand-forest dark:bg-mainGreen/15 dark:text-brand-soft"
                : "text-mainBlack/80 hover:bg-surface-subtle hover:text-mainBlack",
              !isOpenSidebar && "justify-center",
            )
          }
          end={item.href === "/dashboard"}
          prefetch="intent"
        >
          <span className="relative flex items-center gap-2">
            {item.icon && <item.icon aria-hidden="true" size={18} />}
            {!isOpenSidebar && <NavBadgeDot count={badgeCount} />}
            <span className={cn(isOpenSidebar ? "md:block" : "hidden")}>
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
