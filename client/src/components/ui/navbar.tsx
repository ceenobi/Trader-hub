import { Button } from "@/components/ui/button";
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
        "fixed inset-x-0 top-0 z-30 border-b border-border-soft bg-card",
        isOpenSidebar ? "lg:left-50" : "lg:left-12",
      )}
    >
      <div className="container mx-auto flex h-16 items-center justify-between gap-4 px-4">
        <div className="flex items-center gap-4">
          <Link to="/" aria-label="Ownashop home" className="lg:hidden">
            <img src="/logo-only.svg" alt="Ownashop" className="h-8 w-auto dark:brightness-0 dark:invert" />
          </Link>
          <div>
            <p className="text-body font-semibold text-mainBlack">
              {session?.tenantName ?? "Your business"}
            </p>
            <p className="text-caption text-ink-500">
              Welcome back
              {session?.name ? `, ${session.name.split(" ")[0]}` : ""}.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            aria-label={
              theme === "dark"
                ? "Switch to light mode"
                : "Switch to dark mode"
            }
            className="size-11 rounded-full"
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
            className="h-11 rounded-full px-3"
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
