import { Outlet, ScrollRestoration } from "react-router";
import { SeoProvider } from "@/components/provider/seo";
import { ProgressBar } from "@/components/provider/progress-bar";

/**
 * Top-level admin branch root. Kept separate from the trader root so the
 * admin portal never inherits trader chrome, cookie consent, or analytics.
 */
export default function AdminRoot() {
  return (
    <SeoProvider>
      <ScrollRestoration />
      <ProgressBar />
      <Outlet />
    </SeoProvider>
  );
}
