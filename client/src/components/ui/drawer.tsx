import { useState } from "react";
import { ChevronRight, LogOut, Menu, Settings, X } from "lucide-react";
import { NavLink } from "react-router";
import { ROLE_LABELS, sideBarLinks } from "@/lib/constants";
import { useNotifications } from "@/features/notifications/api";
import { badgeCountForPath } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import type { IUser } from "@/types";
import { Avatar, AvatarFallback, AvatarImage } from "./avatar";
import { NavBadge } from "./nav-badge";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "./sheet";

export default function Drawer({
  session,
  onLogout,
}: {
  session?: IUser;
  onLogout?: () => void;
}) {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const notificationsQuery = useNotifications();
  const notifications = notificationsQuery.data?.body ?? [];

  const initials =
    session?.name
      ?.split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U";

  const close = () => setIsOpen(false);

  return (
    <Sheet onOpenChange={setIsOpen} open={isOpen}>
      <SheetTrigger
        render={
          <button
            aria-label="Open navigation menu"
            className="relative flex cursor-pointer flex-col items-center justify-center"
            type="button"
          >
            <Menu />
            <span>Menu</span>
          </button>
        }
      />
      <SheetContent
        aria-describedby={undefined}
        className="w-full rounded-t-[32px] border-l-0 border-white/10 p-0 sm:max-w-md"
        showCloseButton={false}
        side="bottom"
      >
        <div className="max-h-[85dvh] overflow-y-auto bg-card px-4.5 pb-7.5 pt-3">
          <div className="flex items-center gap-3">
            <Avatar className="size-13 shrink-0 rounded-[26px] border-0 bg-mainGreen text-white">
              <AvatarImage src={""} />
              <AvatarFallback className="bg-mainGreen text-base font-medium text-white">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-bold text-mainBlack">
                {session?.name || "User"}
              </p>
              {session && (
                <p className="truncate text-xs text-softGray">
                  {ROLE_LABELS[session.tenantRole]} ·{" "}
                  {session.tenantName ?? "Your business"}
                </p>
              )}
            </div>
            <SheetClose
              render={
                <button
                  aria-label="Close navigation menu"
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-subtle dark:bg-white/10 text-mainBlack focus-visible:ring-2 focus-visible:ring-mainGreen"
                  type="button"
                >
                  <X aria-hidden="true" className="size-4.5" />
                </button>
              }
            />
          </div>

          {sideBarLinks.map((group) => (
            <div className="mt-8" key={group.id}>
              <p className="px-1 pb-1 text-sm font-medium text-softGray">
                {group.title}
              </p>
              <div className="rounded-[22px] border border-[#eef0ef] bg-card px-3.5">
                {group.children
                  .filter(
                    (child) =>
                      child.href !== "/dashboard/reports" ||
                      session?.tenantRole !== "staff",
                  )
                  .map((child) => (
                  <NavLink
                    className={({ isActive }) =>
                      cn(
                        "flex min-h-14 items-center gap-3.5 border-b border-[#eef0ef] py-3 text-mainBlack last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mainGreen",
                        isActive && "text-mainGreen",
                      )
                    }
                    end={child.href === "/dashboard"}
                    key={child.name}
                    onClick={close}
                    prefetch="viewport"
                    to={child.href}
                  >
                    <span
                      className={cn(
                        "grid size-9.5 shrink-0 place-items-center rounded-xl",
                        group.id === "stock"
                          ? "bg-surface-warm text-warm-ink"
                          : "bg-brand-soft text-mainGreen dark:bg-mainGreen/15 dark:text-brand-soft",
                      )}
                    >
                      {child.icon && (
                        <child.icon aria-hidden="true" className="size-4.5" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-base font-medium">
                      {child.name}
                    </span>
                    <NavBadge count={badgeCountForPath(child.href, notifications)} />
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4.5 shrink-0 text-[#5d6862]"
                    />
                  </NavLink>
                ))}
              </div>
            </div>
          ))}

          <div className="mt-4">
            <p className="px-1 pb-1 text-xs font-medium text-softGray">
              Account
            </p>
            <div className="rounded-[22px] border border-[#eef0ef] bg-card px-3.5">
              <NavLink
                className={({ isActive }) =>
                  cn(
                    "flex min-h-14 items-center gap-3.5 border-b border-[#eef0ef] py-3 text-mainBlack focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mainGreen",
                    isActive && "text-mainGreen",
                  )
                }
                onClick={close}
                to="/dashboard/settings"
              >
                <span className="grid size-9.5 shrink-0 place-items-center rounded-xl bg-surface-subtle text-mainBlack">
                  <Settings aria-hidden="true" className="size-4.5" />
                </span>
                <span className="min-w-0 flex-1 truncate text-base font-medium">
                  Settings
                </span>
                <NavBadge
                  count={badgeCountForPath("/dashboard/settings", notifications)}
                />
                <ChevronRight
                  aria-hidden="true"
                  className="size-4.5 shrink-0 text-[#5d6862]"
                />
              </NavLink>
              <button
                className="flex min-h-14 w-full items-center gap-3.5 py-3 text-[#b42318] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mainGreen"
                onClick={() => {
                  close();
                  onLogout?.();
                }}
                type="button"
              >
                <span className="grid size-9.5 shrink-0 place-items-center rounded-xl bg-status-out-bg text-status-out">
                  <LogOut aria-hidden="true" className="size-4.5" />
                </span>
                <span className="flex-1 text-left text-base font-medium">
                  Log out
                </span>
              </button>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
