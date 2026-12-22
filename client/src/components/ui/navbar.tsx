import { Button } from "@/components/ui/button";
import GlobalSearch from "@/components/ui/global-search";
import RoleBadge from "@/components/ui/role-badge";
import NotificationsDialog from "@/features/notifications/notifications-dialog";
import { cn } from "@/lib/utils";
import type { IUser } from "@/types";
import type { UseMutationResult } from "@tanstack/react-query";
import { LogOut, Moon, Sun } from "lucide-react";
import { Link } from "react-router";
import { useTheme } from "@/lib/theme";

export default function Navbar({
  session,
  logoutMutation,
  isOpenSidebar,
}: {
  session: IUser | undefined;
  logoutMutation: UseMutationResult<void, unknown, void, unknown>;
  isOpenSidebar: boolean;
}) {
  const { theme, toggleTheme } = useTheme();
  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-30 border-b border-border-soft bg-background/85 backdrop-blur-md transition-[left] duration-300 ease-in-out",
        isOpenSidebar ? "lg:left-50" : "lg:left-12",
      )}
    >
      <div className="container mx-auto flex h-16 items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            aria-label="Ownashop home"
            className="shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
            to="/"
          >
            <img
              alt="Ownashop"
              className="h-8 w-auto dark:brightness-0 dark:invert"
              src="/logo-only.svg"
            />
          </Link>
          <div className="min-w-0">
            <p className="truncate font-heading text-base font-bold leading-5 tracking-tight text-mainBlack">
              {session?.tenantName ?? "Your business"}
            </p>
            <p className="truncate text-caption text-softGray">
              Welcome back
              {session?.name ? `, ${session.name.split(" ")[0]}` : ""}.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <GlobalSearch tenantRole={session?.tenantRole} />
          <Button
            aria-label={
              theme === "dark"
                ? "Switch to light mode"
                : "Switch to dark mode"
            }
            className="size-11 rounded-full border-border-soft bg-card"
            onClick={toggleTheme}
            type="button"
            variant="outline"
          >
            {theme === "dark" ? (
              <Sun aria-hidden="true" />
            ) : (
              <Moon aria-hidden="true" />
            )}
          </Button>
          <NotificationsDialog />
          {session && (
            <RoleBadge
              className="hidden sm:inline-flex"
              role={session.tenantRole}
            />
          )}
          <Button
            className="h-11 rounded-full border-border-soft bg-card px-3 sm:px-4"
            disabled={logoutMutation.isPending}
            onClick={() => logoutMutation.mutate()}
            type="button"
            variant="outline"
          >
            <LogOut aria-hidden="true" />
            <span className="hidden sm:inline">
              {logoutMutation.isPending ? "Signing out…" : "Sign out"}
            </span>
            <span className="sr-only sm:hidden">Sign out</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
