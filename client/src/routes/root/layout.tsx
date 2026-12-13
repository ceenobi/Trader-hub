import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { useEffect } from "react";
import { SeoProvider } from "@/components/provider/seo";
import { ProgressBar } from "@/components/provider/progress-bar";
import { trackPageview } from "@/lib/analytics";

export default function Root() {
  const { pathname } = useLocation();

  // One pageview per navigation, with the router as the only source.
  useEffect(() => {
    trackPageview(pathname);
  }, [pathname]);

  return (
    <SeoProvider>
      <ScrollRestoration />
      <ProgressBar />
      <Outlet />
    </SeoProvider>
  );
}
