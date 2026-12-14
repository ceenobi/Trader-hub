import { Outlet, ScrollRestoration, useLocation, useNavigate } from "react-router";
import { useEffect } from "react";
import { SeoProvider } from "@/components/provider/seo";
import { ProgressBar } from "@/components/provider/progress-bar";
import CookieConsent from "@/components/ui/cookie-consent";
import { trackPageview } from "@/lib/analytics";
import { SUBSCRIPTION_INACTIVE_EVENT } from "@/lib/api";

export default function Root() {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  // One pageview per navigation, with the router as the only source.
  useEffect(() => {
    trackPageview(pathname);
  }, [pathname]);

  // A blocked write anywhere in the app lands on the plan-ended state.
  useEffect(() => {
    const showPlanEnded = () => {
      if (window.location.pathname !== "/subscription-inactive") {
        navigate("/subscription-inactive");
      }
    };
    window.addEventListener(SUBSCRIPTION_INACTIVE_EVENT, showPlanEnded);
    return () =>
      window.removeEventListener(SUBSCRIPTION_INACTIVE_EVENT, showPlanEnded);
  }, [navigate]);

  return (
    <SeoProvider>
      <ScrollRestoration />
      <ProgressBar />
      <Outlet />
      <CookieConsent />
    </SeoProvider>
  );
}
