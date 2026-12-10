import { Button } from "@/components/ui/button";
import { sideBarLinks, type SidebarLinkItem } from "@/lib/constants";
import type { BillingPlanId, CurrentSubscription, IUser } from "@/types";
import { cn } from "cn";
import { PanelRightClose } from "lucide-react";
import { Link, NavLink } from "react-router";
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
  subscription,
}: SidebarProps) {
  const planLabel = subscription?.planId
    ? PLAN_LABELS[subscription.planId]
    : "No plan selected";
  return (
    <aside
      className={cn(
        `hidden lg:flex flex-col border-r border-border-soft bg-white top-0 fixed z-30 transition-[width] duration-300 ease-in-out min-h-svh`,
        isOpenSidebar ? "lg:w-50 px-2" : "lg:w-12",
      )}
    >
      <div className="flex-1 space-y-2 overflow-x-hidden overflow-y-auto py-2">
        <div
          className={cn(
            "flex items-center",
            isOpenSidebar ? "justify-between px-2" : "justify-center",
          )}
        >
          {isOpenSidebar && (
            <Link aria-label="OjaHub dashboard" to="/dashboard">
              <img alt="OjaHub" className="h-8 w-auto" src="/logo-green.svg" />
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
        {sideBarLinks.map((item) => (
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
        <div className="border-t border-border-soft py-3">
          <div className="flex flex-col gap-2 rounded-2xl bg-surface-warm p-4">
            <p className="text-sm font-semibold text-warm-ink">{planLabel}</p>
            <p className="text-xs font-medium text-warm-ink/80">
              {getTrialSummary(subscription)}
            </p>
            <div
              aria-hidden="true"
              className="h-1 w-full rounded-full bg-warm-ink/20"
            />
            <Link
              className="text-xs font-medium text-warm-ink underline underline-offset-2 hover:text-mainBlack focus-visible:rounded focus-visible:ring-2 focus-visible:ring-mainGreen"
              to="/onboarding?step=4"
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
  return (
    <Tooltip>
      <TooltipTrigger className="w-full">
        <NavLink
          to={item.href}
          className={({ isActive }) =>
            cn(
              "flex min-h-8 w-full items-center gap-2 rounded-xl p-2 text-sm capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mainGreen",
              isActive
                ? "bg-brand-soft font-medium text-brand-forest"
                : "text-mainBlack/80 hover:bg-surface-subtle hover:text-mainBlack",
              !isOpenSidebar && "justify-center",
            )
          }
          end={item.href === "/dashboard"}
          prefetch="intent"
        >
          <span className="flex items-center gap-2">
            {item.icon && <item.icon aria-hidden="true" size={18} />}
            <span className={cn(isOpenSidebar ? "md:block" : "hidden")}>
              {item.name}
            </span>
          </span>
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
