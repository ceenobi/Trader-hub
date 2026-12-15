import { track } from "@/lib/analytics";

/** Shared focus treatment for marketing links and buttons. */
export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen";

/**
 * On the home page an in-page link stays "#features"; anywhere else it has to
 * point back to the home page, or the anchor goes nowhere.
 */
export const anchorHref = (pathname: string, hash: string): string =>
  pathname === "/" ? hash : `/${hash}`;

/**
 * One event for every call to action, with where it was and (for pricing)
 * which plan. Only the location and plan id leave the browser - never a name,
 * email or amount - and nothing is sent unless analytics consent was given.
 */
export const trackCta = (location: string, plan?: string): void =>
  track("marketing_cta_clicked", { location, ...(plan ? { plan } : {}) });
