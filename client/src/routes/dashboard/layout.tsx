import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Outlet, useNavigate } from "react-router";
import { toast } from "sonner";
import SidebarPanel from "@/components/ui/sidebar";
import { api } from "@/lib/api";
import { identifyUser, resetAnalytics } from "@/lib/analytics";
import { clearOfflineDeviceData } from "@/lib/offline-db";
import { clearPickLists } from "@/lib/pick-list";
import { clearOrderCaptureText } from "@/lib/order-capture-draft";
import { clearOnboardingProgress } from "@/lib/onboarding-progress";
import { cn, queryClient } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type { CurrentSubscriptionResponse } from "@/types";
import useSidebar from "@/hooks/useSidebar";
import Navbar from "@/components/ui/navbar";
import Footer from "@/components/ui/footer";
//import DashboardMobileNav from "@/components/ui/dashboard-mobile-nav";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useNotificationStream } from "@/features/notifications/use-notification-stream";
import { useSyncPendingPayments } from "@/features/invoices/use-offline-payments";
import {
  useSyncPendingInvoices,
  useWarmOfflineCatalogue,
} from "@/features/invoices/use-offline-invoices";

export default function DashboardLayout() {
  const navigate = useNavigate();
  const { isOpenSidebar, setIsOpenSidebar, toggleSidebar } = useSidebar();
  useNotificationStream();
  // Sends any payment or invoice saved while this phone was offline.
  useSyncPendingPayments();
  useSyncPendingInvoices();
  // Keeps a fresh catalogue on the device for offline invoicing.
  useWarmOfflineCatalogue();
  const sessionQuery = useQuery(getSessionQuery());
  const session = sessionQuery.data ?? undefined;
  const isMobile = useIsMobile({ MOBILE_BREAKPOINT: 576 });
  //const canManageTeam =
  //session?.tenantRole === "owner" || session?.tenantRole === "manager";

  const subscriptionQuery = useQuery({
    queryKey: ["subscription-current"],
    queryFn: () =>
      api.get<CurrentSubscriptionResponse["body"]>("/subscriptions/current"),
  });
  const subscription = subscriptionQuery.data?.body;

  // Analytics identify by internal id only (never email or phone).
  useEffect(() => {
    if (session?._id) identifyUser(session._id, { role: session.tenantRole });
  }, [session?._id, session?.tenantRole]);

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await api.post("/auth/logout", {});
    },
    onSuccess: async () => {
      await clearOfflineDeviceData();
      clearPickLists();
      clearOrderCaptureText();
      resetAnalytics();
      clearOnboardingProgress();
      queryClient.clear();
      toast.success("Signed out.");
      navigate("/auth/login", { replace: true });
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="min-h-screen bg-background">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-mainBlack focus:ring-2 focus:ring-ring"
        href="#main-content"
      >
        Skip to content
      </a>
      <Navbar
        session={session}
        logoutMutation={logoutMutation}
        isOpenSidebar={isOpenSidebar}
      />
      <SidebarPanel
        isOpenSidebar={isOpenSidebar}
        setIsOpenSidebar={setIsOpenSidebar}
        toggleSidebar={toggleSidebar}
        subscription={subscription}
      />
      <main
        className={cn(
          `min-h-svh pb-28 pt-20 transition-[margin] duration-300 ease-in-out lg:pb-8 lg:ml-50`,
          {
            "lg:ml-12": !isOpenSidebar,
          },
        )}
        id="main-content"
      >
        {session ? <Outlet context={{ session }} /> : null}
        {isMobile ? (
          <Footer onLogout={() => logoutMutation.mutate()} session={session} />
        ) : null}
      </main>
    </div>
  );
}
