import { useMutation, useQuery } from "@tanstack/react-query";
import { Outlet, useNavigate } from "react-router";
import { toast } from "sonner";
import SidebarPanel from "@/components/ui/sidebar";
import { api } from "@/lib/api";
import { clearOnboardingProgress } from "@/lib/onboarding-progress";
import { cn, queryClient } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type { CurrentSubscriptionResponse } from "@/types";
import useSidebar from "@/hooks/useSidebar";
import Navbar from "@/components/ui/navbar";
import Footer from "@/components/ui/footer";
import DashboardMobileNav from "@/components/ui/dashboard-mobile-nav";
import { useIsMobile } from "@/hooks/useIsMobile";
import { ROLE_LABELS } from "@/lib/constants";

export default function DashboardLayout() {
  const navigate = useNavigate();
  const { isOpenSidebar, setIsOpenSidebar, toggleSidebar } = useSidebar();
  const sessionQuery = useQuery(getSessionQuery());
  const session = sessionQuery.data;
  const isMobile = useIsMobile({ MOBILE_BREAKPOINT: 576 });
  //const canManageTeam =
  //session?.tenantRole === "owner" || session?.tenantRole === "manager";

  const subscriptionQuery = useQuery({
    queryKey: ["subscription-current"],
    queryFn: () =>
      api.get<CurrentSubscriptionResponse["body"]>("/subscriptions/current"),
  });
  const subscription = subscriptionQuery.data?.body;
  //const isOwner = session?.tenantRole === "owner";

  // let subscriptionNotice: {
  //   title: string;
  //   detail: string;
  //   tone: "info" | "warning";
  // } | null = null;
  // if (subscription?.status === "trialing") {
  //   subscriptionNotice = {
  //     title: "Your free trial is running",
  //     detail: `It ends on ${formatDate(subscription.trialEndsAt)}. Nothing has been charged — choose a plan when you're ready.`,
  //     tone: "info",
  //   };
  // } else if (
  //   subscription?.status === "expired" ||
  //   subscription?.status === "past_due"
  // ) {
  //   subscriptionNotice = {
  //     title:
  //       subscription.status === "expired"
  //         ? "Your trial has ended"
  //         : "A payment is due",
  //     detail:
  //       subscription.status === "expired"
  //         ? "Choose a plan to continue using OjaHub."
  //         : "Update your plan to restore your subscription.",
  //     tone: "warning",
  //   };
  // } else if (
  //   subscription?.status === "none" ||
  //   subscription?.status === "pending"
  // ) {
  //   subscriptionNotice = {
  //     title: "No active plan yet",
  //     detail: "Choose a plan or start your 7-day free trial.",
  //     tone: "info",
  //   };
  // }

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await api.post("/auth/logout", {});
    },
    onSuccess: () => {
      clearOnboardingProgress();
      queryClient.clear();
      toast.success("Signed out.");
      navigate("/auth/login", { replace: true });
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="min-h-screen bg-white">
      <Navbar
        session={session}
        logoutMutation={logoutMutation}
        ROLE_LABELS={ROLE_LABELS}
        isOpenSidebar={isOpenSidebar}
      />
      <SidebarPanel
        isOpenSidebar={isOpenSidebar}
        setIsOpenSidebar={setIsOpenSidebar}
        toggleSidebar={toggleSidebar}
        subscription={subscription}
      />
      <main className={cn(`space-y-4 py-20 lg:ml-50`, { "lg:ml-12": !isOpenSidebar })}>
        <DashboardMobileNav />
        <Outlet context={{ session }} />
        {isMobile ? <Footer session={session} /> : null}
        {/* <>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mainGreen">
            Dashboard
          </p>
          <h1 className="mt-2 text-3xl font-bold text-mainBlack sm:text-4xl">
            {session?.tenantName ?? "Your business"}
          </h1>
          <p className="mt-2 max-w-xl text-softGray">
            Welcome back{session?.name ? `, ${session.name.split(" ")[0]}` : ""}
            . Manage your team here while the store, product, and invoice tools
            are being built.
          </p>

          {subscriptionNotice && (
            <div
              className={`mt-6 flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
                subscriptionNotice.tone === "warning"
                  ? "border-amber-200 bg-amber-50"
                  : "border-mainGreen/20 bg-mainGreen/5"
              }`}
              role="status"
            >
              <div>
                <p
                  className={`font-semibold ${
                    subscriptionNotice.tone === "warning"
                      ? "text-amber-900"
                      : "text-mainBlack"
                  }`}
                >
                  {subscriptionNotice.title}
                </p>
                <p
                  className={`mt-1 text-sm ${
                    subscriptionNotice.tone === "warning"
                      ? "text-amber-800"
                      : "text-softGray"
                  }`}
                >
                  {subscriptionNotice.detail}
                </p>
              </div>
              {isOwner && (
                <Button
                  className="h-10 shrink-0 rounded-full bg-mainGreen hover:bg-mainGreen/90"
                  render={<Link to="/onboarding?step=4" />}
                >
                  {subscription?.status === "trialing"
                    ? "Choose a plan"
                    : "Manage plan"}
                  <ArrowRight aria-hidden="true" />
                </Button>
              )}
            </div>
          )}

          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            <section className="rounded-3xl border border-border bg-white p-5 shadow-sm">
              <span className="flex size-10 items-center justify-center rounded-full bg-mainGreen/10">
                <Users aria-hidden="true" className="size-5 text-mainGreen" />
              </span>
              <h2 className="mt-4 font-semibold text-mainBlack">Your team</h2>
              <p className="mt-1 text-sm leading-6 text-softGray">
                {canManageTeam
                  ? "Invite staff, update roles, and manage who has access."
                  : "See who you work with. Owners and managers control access."}
              </p>
              <Button
                variant="outline"
                className="mt-4 h-10 rounded-full"
                render={<Link to="/team" />}
              >
                Open team
                <ArrowRight aria-hidden="true" />
              </Button>
            </section>

            <section className="rounded-3xl border border-border bg-white p-5 shadow-sm">
              <span className="flex size-10 items-center justify-center rounded-full bg-mainGreen/10">
                <Store aria-hidden="true" className="size-5 text-mainGreen" />
              </span>
              <h2 className="mt-4 font-semibold text-mainBlack">
                Stores &amp; products
              </h2>
              <p className="mt-1 text-sm leading-6 text-softGray">
                Store and product management screens are next on the roadmap.
              </p>
              <span className="mt-4 inline-flex h-10 items-center rounded-full bg-muted px-4 text-xs font-semibold text-softGray">
                Coming soon
              </span>
            </section>

            <section className="rounded-3xl border border-border bg-white p-5 shadow-sm">
              <span className="flex size-10 items-center justify-center rounded-full bg-mainGreen/10">
                <Wallet aria-hidden="true" className="size-5 text-mainGreen" />
              </span>
              <h2 className="mt-4 font-semibold text-mainBlack">Billing</h2>
              <p className="mt-1 text-sm leading-6 text-softGray">
                Your subscription is managed at the business level, so every
                team member is covered by one plan.
              </p>
              {session?.tenantRole === "owner" && (
                <Button
                  variant="outline"
                  className="mt-4 h-10 rounded-full"
                  render={<Link to="/onboarding?step=4" />}
                >
                  Manage plan
                  <ArrowRight aria-hidden="true" />
                </Button>
              )}
            </section>
          </div>
        </> */}
      </main>
    </div>
  );
}
