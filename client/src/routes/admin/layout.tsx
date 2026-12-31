import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import {
  Activity,
  Building2,
  ClipboardCheck,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  ScrollText,
  ShieldCheck,
  Users,
  Webhook,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import Modal from "@/components/ui/modal";
import { api } from "@/lib/api";
import { getSessionQuery } from "@/middlewares/auth";
import { cn, queryClient } from "@/lib/utils";
import { resetAnalytics } from "@/lib/analytics";
import { AUDIT_ROLE_LABELS, getErrorMessage } from "@/lib/admin";
import type { ForgotPasswordResponse } from "@/types";

type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
};

const NAV_ITEMS: NavItem[] = [
  { to: "/admin/overview", label: "Overview", icon: LayoutDashboard },
  { to: "/admin/businesses", label: "Businesses", icon: Building2 },
  { to: "/admin/verifications", label: "Verifications", icon: ClipboardCheck },
  { to: "/admin/staff", label: "Staff", icon: Users },
  { to: "/admin/audit", label: "Audit", icon: ScrollText },
  { to: "/admin/operations", label: "Operations", icon: Activity },
  { to: "/admin/webhook-events", label: "Webhook events", icon: Webhook },
];

const initialsFor = (name?: string): string => {
  const parts = (name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "A";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
};

function BrandMark() {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime text-lime-ink">
        <ShieldCheck aria-hidden="true" className="size-5" />
      </span>
      <span className="min-w-0">
        <span className="block font-heading text-base font-bold leading-5 tracking-tight text-white">
          Ownashop
        </span>
        <span className="block text-caption text-chrome-muted">
          Admin console
        </span>
      </span>
    </div>
  );
}

function NavItems({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Admin sections" className="flex flex-col gap-1">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            className={({ isActive }) =>
              cn(
                "flex min-h-11 items-center gap-3 rounded-xl px-3 text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-lime",
                isActive
                  ? "bg-chrome-raised text-white"
                  : "text-chrome-text hover:bg-chrome-raised/70 hover:text-white",
              )
            }
            key={item.to}
            onClick={onNavigate}
            to={item.to}
          >
            {({ isActive }) => (
              <>
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 shrink-0 rounded-full bg-lime transition-opacity",
                    isActive ? "opacity-100" : "opacity-0",
                  )}
                />
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0",
                    isActive ? "text-chrome-lime" : "text-chrome-muted",
                  )}
                />
                <span className="min-w-0 truncate">{item.label}</span>
              </>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}

function StaffSummary({
  name,
  email,
  role,
}: {
  name?: string;
  email?: string;
  role?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="grid size-9 shrink-0 place-items-center rounded-full bg-chrome-raised font-heading text-caption font-bold text-lime"
      >
        {initialsFor(name)}
      </span>
      <div className="min-w-0">
        <p className="truncate text-caption font-semibold text-white">
          {name ?? "Ownashop staff"}
        </p>
        <p className="truncate text-micro text-chrome-muted">
          {email ?? "Signed in"} · {AUDIT_ROLE_LABELS[role ?? ""] ?? role}
        </p>
      </div>
    </div>
  );
}

export default function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(location.pathname);
  const sessionQuery = useQuery(getSessionQuery());
  const session = sessionQuery.data;

  // Close the mobile drawer whenever navigation lands on a new path.
  if (menuPath !== location.pathname) {
    setMenuPath(location.pathname);
    setMobileOpen(false);
  }

  const resetPasswordMutation = useMutation({
    mutationFn: async () => {
      if (!session?.email) throw new Error("Your account email is unavailable.");
      return api.post<ForgotPasswordResponse["body"]>("/auth/forgot-password", {
        email: session.email,
        portal: "admin",
      });
    },
    onSuccess: (response) => {
      setResetOpen(false);
      toast.success(response.message);
    },
    onError: (error) =>
      toast.error(getErrorMessage(error, "Could not send the reset link.")),
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await api.post("/auth/logout", {});
    },
    onSuccess: () => {
      queryClient.clear();
      resetAnalytics();
      toast.success("Signed out.");
      navigate("/admin/login", { replace: true });
    },
    onError: (error) => toast.error(error.message),
  });

  const currentSection =
    NAV_ITEMS.find(
      (item) =>
        location.pathname === item.to ||
        location.pathname.startsWith(`${item.to}/`),
    )?.label ?? "Admin";

  return (
    <div className="min-h-svh bg-background">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-card focus:px-4 focus:py-2 focus:text-body focus:font-semibold focus:text-foreground focus:ring-2 focus:ring-ring"
        href="#main-content"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-ink-950 text-chrome-text lg:flex">
        <div className="flex items-center justify-between gap-2 px-5 py-5">
          <BrandMark />
        </div>
        <p className="mx-5 mb-4 rounded-lg border border-chrome-border bg-chrome-raised/60 px-3 py-2 text-micro text-chrome-muted">
          Support access is audited. Every view and change is logged.
        </p>
        <div className="flex-1 overflow-y-auto px-3 py-1">
          <NavItems />
        </div>
        <div className="border-t border-chrome-border p-4">
          <StaffSummary
            email={session?.email}
            name={session?.name}
            role={session?.role}
          />
          <Button
            className="mt-3 h-11 w-full rounded-xl text-chrome-text hover:bg-chrome-raised hover:text-white"
            disabled={!session?.email}
            onClick={() => setResetOpen(true)}
            type="button"
            variant="ghost"
          >
            <KeyRound aria-hidden="true" />
            Reset password
          </Button>
          <Button
            className="mt-1 h-11 w-full rounded-xl text-chrome-text hover:bg-chrome-raised hover:text-white"
            disabled={logoutMutation.isPending}
            onClick={() => logoutMutation.mutate()}
            type="button"
            variant="ghost"
          >
            <LogOut aria-hidden="true" />
            {logoutMutation.isPending ? "Signing out…" : "Sign out"}
          </Button>
        </div>
      </aside>

      <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-chrome-border bg-ink-950 px-4 text-chrome-text lg:hidden">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-xl bg-lime text-lime-ink"
          >
            <ShieldCheck className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-heading text-base font-bold leading-5 text-white">
              Ownashop Admin
            </p>
            <p className="truncate text-caption text-chrome-muted">
              {currentSection}
            </p>
          </div>
        </div>
        <Button
          aria-controls="admin-mobile-nav"
          aria-expanded={mobileOpen}
          aria-label={mobileOpen ? "Close admin navigation" : "Open admin navigation"}
          className="size-11 rounded-xl text-chrome-text hover:bg-chrome-raised hover:text-white"
          onClick={() => setMobileOpen((open) => !open)}
          type="button"
          variant="ghost"
        >
          {mobileOpen ? (
            <X aria-hidden="true" />
          ) : (
            <Menu aria-hidden="true" />
          )}
        </Button>
      </header>

      {mobileOpen && (
        <div
          className="sticky top-16 z-30 border-b border-chrome-border bg-ink-950 px-4 pb-4 pt-3 shadow-overlay lg:hidden"
          id="admin-mobile-nav"
        >
          <NavItems onNavigate={() => setMobileOpen(false)} />
          <div className="mt-4 border-t border-chrome-border pt-4">
            <StaffSummary
              email={session?.email}
              name={session?.name}
              role={session?.role}
            />
            <Button
              className="mt-3 h-11 w-full rounded-xl text-chrome-text hover:bg-chrome-raised hover:text-white"
              disabled={!session?.email}
              onClick={() => {
                setMobileOpen(false);
                setResetOpen(true);
              }}
              type="button"
              variant="ghost"
            >
              <KeyRound aria-hidden="true" />
              Reset password
            </Button>
            <Button
              className="mt-1 h-11 w-full rounded-xl text-chrome-text hover:bg-chrome-raised hover:text-white"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
              type="button"
              variant="ghost"
            >
              <LogOut aria-hidden="true" />
              {logoutMutation.isPending ? "Signing out…" : "Sign out"}
            </Button>
          </div>
        </div>
      )}

      <main className="lg:pl-64" id="main-content">
        <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </div>
      </main>

      <Modal
        description={`We will email a reset link to ${session?.email ?? "your staff email"}. Opening it lets you choose a new password and signs you out of every device, including this console.`}
        isOpen={resetOpen}
        setIsOpen={setResetOpen}
        title="Reset your password?"
      >
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          <Button
            onClick={() => setResetOpen(false)}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            disabled={resetPasswordMutation.isPending || !session?.email}
            onClick={() => resetPasswordMutation.mutate()}
            type="button"
          >
            {resetPasswordMutation.isPending && (
              <Loader2 aria-hidden="true" className="animate-spin" />
            )}
            {resetPasswordMutation.isPending
              ? "Sending…"
              : "Send reset link"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
