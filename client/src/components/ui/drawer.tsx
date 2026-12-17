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
            className="relative flex min-h-12 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-1 text-micro font-medium text-softGray transition-colors hover:text-mainBlack focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            type="button"
          >
            <Menu aria-hidden="true" className="size-5" />
            <span>Menu</span>
          </button>
        }
      />
      <SheetContent
        aria-describedby={undefined}
        className="w-full rounded-t-3xl border-l-0 border-border-soft p-0 sm:max-w-md"
        showCloseButton={false}
        side="bottom"
      >
        <div className="max-h-[85dvh] overflow-y-auto bg-card px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3">
          <div className="flex items-center gap-3">
            <Avatar className="size-12 shrink-0 rounded-2xl border-0 bg-lime">
              <AvatarImage src={""} />
              <AvatarFallback className="rounded-2xl bg-lime font-heading text-base font-bold text-lime-ink">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate font-heading text-lg font-bold tracking-tight text-mainBlack">
                {session?.name || "User"}
              </p>
              {session && (
                <p className="truncate text-caption text-softGray">
                  {ROLE_LABELS[session.tenantRole]} ·{" "}
                  {session.tenantName ?? "Your business"}
                </p>
              )}
            </div>
            <SheetClose
              render={
                <button
                  aria-label="Close navigation menu"
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-subtle text-mainBlack transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  type="button"
                >
                  <X aria-hidden="true" className="size-4.5" />
                </button>
              }
            />
          </div>

          {sideBarLinks.map((group) => (
            <div className="mt-6" key={group.id}>
              <p className="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-softGray">
                {group.title}
              </p>
              <div className="overflow-hidden rounded-2xl border border-border-soft bg-card">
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
                          "flex min-h-14 items-center gap-3.5 border-b border-border-soft/70 px-3 py-2.5 text-mainBlack transition-colors last:border-b-0 hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                          isActive && "font-semibold",
                        )
                      }
                      end={child.href === "/dashboard"}
                      key={child.name}
                      onClick={close}
                      prefetch="viewport"
                      to={child.href}
                    >
                      {({ isActive }) => (
                        <>
                          <span
                            className={cn(
                              "grid size-9.5 shrink-0 place-items-center rounded-xl transition-colors",
                              isActive
                                ? "bg-lime text-lime-ink"
                                : group.id === "stock"
                                  ? "bg-surface-warm text-warm-ink"
                                  : "bg-lime-soft text-lime-ink dark:bg-lime/15 dark:text-lime",
                            )}
                          >
                            {child.icon && (
                              <child.icon
                                aria-hidden="true"
                                className="size-4.5"
                              />
                            )}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-base">
                            {child.name}
                          </span>
                          <NavBadge
                            count={badgeCountForPath(child.href, notifications)}
                          />
                          <ChevronRight
                            aria-hidden="true"
                            className="size-4 shrink-0 text-ink-300"
                          />
                        </>
                      )}
                    </NavLink>
                  ))}
              </div>
            </div>
          ))}

          <div className="mt-5">
            <p className="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-softGray">
              Account
            </p>
            <div className="overflow-hidden rounded-2xl border border-border-soft bg-card">
              <NavLink
                className={({ isActive }) =>
                  cn(
                    "flex min-h-14 items-center gap-3.5 border-b border-border-soft/70 px-3 py-2.5 text-mainBlack transition-colors hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    isActive && "font-semibold",
                  )
                }
                onClick={close}
                to="/dashboard/settings"
              >
                <span className="grid size-9.5 shrink-0 place-items-center rounded-xl bg-surface-subtle text-mainBlack">
                  <Settings aria-hidden="true" className="size-4.5" />
                </span>
                <span className="min-w-0 flex-1 truncate text-base">
                  Settings
                </span>
                <NavBadge
                  count={badgeCountForPath("/dashboard/settings", notifications)}
                />
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-ink-300"
                />
              </NavLink>
              <button
                className="flex min-h-14 w-full items-center gap-3.5 px-3 py-2.5 text-status-out transition-colors hover:bg-status-out-bg/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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
