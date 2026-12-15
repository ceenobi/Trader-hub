import { useEffect, type ReactNode } from "react";
import { MarketingNav } from "./marketing-nav";
import { MarketingFooter } from "./marketing-footer";
import { MobileCta } from "./mobile-cta";

/**
 * The frame every public marketing page shares: header, footer, the phone-only
 * sticky CTA, and smooth anchor scrolling.
 *
 * Smooth scrolling is applied to <html> only while a marketing page is
 * mounted, so dashboard route changes stay instant; the global reduced-motion
 * rule in index.css overrides it for users who asked for less motion.
 */
export function MarketingShell({ children }: { children: ReactNode }) {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("scroll-smooth");
    return () => root.classList.remove("scroll-smooth");
  }, []);

  return (
    <div className="min-h-svh bg-background">
      <MarketingNav />
      <main>{children}</main>
      <MarketingFooter />
      <MobileCta />
    </div>
  );
}
