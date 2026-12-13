import posthog from "posthog-js";

const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const host =
  (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ??
  "https://eu.i.posthog.com";

/**
 * Analytics is on only in a production build with a key. Local development
 * never sends anything, so testing cannot pollute the funnel data.
 */
export const analyticsEnabled = Boolean(key) && !import.meta.env.DEV;

export const initAnalytics = (): void => {
  if (!analyticsEnabled || !key) return;
  posthog.init(key, {
    api_host: host,
    // Pageviews come from the router so client-side navigation is counted once.
    capture_pageview: false,
    // No autocapture: the UI shows customer names, prices, and stock values,
    // and only the explicitly named events below may leave the browser.
    autocapture: false,
    mask_all_text: true,
    mask_all_element_attributes: true,
    disable_session_recording: true,
  });
};

/** Sends a named event. Properties must never contain PII. */
export const track = (
  event: string,
  properties?: Record<string, unknown>,
): void => {
  if (!analyticsEnabled) return;
  posthog.capture(event, properties);
};

export const trackPageview = (path: string): void => {
  track("$pageview", { path, $current_url: window.location.href });
};

/** Distinct id is the internal user id, never the email. */
export const identifyUser = (
  userId: string,
  properties?: Record<string, unknown>,
): void => {
  if (!analyticsEnabled) return;
  posthog.identify(userId, properties);
};

export const resetAnalytics = (): void => {
  if (!analyticsEnabled) return;
  posthog.reset();
};
