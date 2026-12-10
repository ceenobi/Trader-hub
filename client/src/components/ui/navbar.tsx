import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { IUser, TenantRole } from "@/types";
import type { UseMutationResult } from "@tanstack/react-query";
import { Bell, LogOut } from "lucide-react";
import { Link } from "react-router";
import { toast } from "sonner";

export default function Navbar({
  session,
  logoutMutation,
  ROLE_LABELS,
  isOpenSidebar,
}: {
  session: IUser | undefined;
  logoutMutation: UseMutationResult<void, unknown, void, unknown>;
  ROLE_LABELS: Record<TenantRole, string>;
  isOpenSidebar: boolean;
}) {
  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-30 border-b border-border-soft bg-white",
        isOpenSidebar ? "lg:left-50" : "lg:left-12",
      )}
    >
      <div className="container mx-auto flex h-16 items-center justify-between gap-4 px-4">
        <div className="flex items-center gap-4">
          <Link to="/" aria-label="OjaHub home" className="lg:hidden">
            <img src="/logo-only.svg" alt="OjaHub" className="h-8 w-auto" />
          </Link>
          <div>
            <h1 className="text-sm font-semibold text-mainBlack">
              {session?.tenantName ?? "Your business"}
            </h1>
            <p className="text-xs text-softGray">
              Welcome back
              {session?.name ? `, ${session.name.split(" ")[0]}` : ""}.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            aria-label="Notifications"
            className="size-10 rounded-full text-softGray hover:text-mainBlack"
            onClick={() => toast.info("Notifications are coming soon.")}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Bell aria-hidden="true" />
          </Button>
          {session && (
            <span className="hidden rounded-full bg-surface-subtle px-3 py-1 text-xs font-semibold text-softGray sm:inline">
              {ROLE_LABELS[session.tenantRole]}
            </span>
          )}
          <Button
            className="h-10 rounded-full px-3"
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
