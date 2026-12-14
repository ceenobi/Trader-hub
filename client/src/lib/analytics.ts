import posthog from "posthog-js";
import { CONSENT_CHANGED_EVENT, readConsent } from "./consent";

const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const host =
  (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ??
  "https://us.i.posthog.com";

/**
 * Analytics is on only in a production build with a key. Local development
 * never sends anything, so testing cannot pollute the funnel data.
 */
export const analyticsEnabled = Boolean(key) && !import.meta.env.DEV;

/** Nothing is sent, and no storage is written, before an explicit opt-in. */
const isAllowed = (): boolean =>
  analyticsEnabled && readConsent()?.analytics === true;

let started = false;

/** URL properties must never carry query strings: they hold tokens and emails. */
const stripQuery = (value: unknown): unknown => {
  if (typeof value !== "string") return value;
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return value;
  }
};

const privacySafeEvent = <
  T extends { properties?: Record<string, unknown> } | null,
>(
  event: T,
): T => {
  const properties = event?.properties;
  if (properties) {
    for (const property of [
      "$current_url",
      "$initial_current_url",
      "$referrer",
      "$initial_referrer",
    ]) {
      if (property in properties) {
        properties[property] = stripQuery(properties[property]);
      }
    }
  }
  return event;
};

const start = (): void => {
  if (!key || !isAllowed()) return;
  if (started) {
    posthog.opt_in_capturing();
    return;
  }
  posthog.init(key, {
    api_host: host,
    // Pageviews come from the router so client-side navigation is counted once.
    capture_pageview: false,
    // Keep analytics out of cookies entirely; local storage only after consent.
    persistence: "localStorage",
    // No autocapture: the UI shows customer names, prices, and stock values,
    // and only the explicitly named events below may leave the browser.
    autocapture: false,
    mask_all_text: true,
    mask_all_element_attributes: true,
    disable_session_recording: true,
    // Nothing beyond the named events: no surveys or feature-flag calls.
    disable_surveys: true,
    advanced_disable_flags: true,
    before_send: privacySafeEvent,
  });
  // A previous "Reject" persists PostHog's own opt-out across reloads, so an
  // explicit opt-in must override it after init.
  posthog.opt_in_capturing();
  started = true;
};

const stop = (): void => {
  if (!started) return;
  posthog.reset();
  posthog.opt_out_capturing();
};

/**
 * Starts analytics only after the visitor consents, and stops it when consent
 * is withdrawn. Without a saved choice nothing is initialized at all.
 */
export const initAnalytics = (): void => {
  if (!analyticsEnabled) return;
  let allowed = isAllowed();
  start();
  window.addEventListener(CONSENT_CHANGED_EVENT, () => {
    const allowedNow = isAllowed();
    if (allowedNow) {
      start();
      // The page loaded before consent, so its view was never counted.
      if (!allowed) trackPageview(window.location.pathname);
    } else {
      stop();
    }
    allowed = allowedNow;
  });
};

/** Sends a named event. Properties must never contain PII. */
export const track = (
  event: string,
  properties?: Record<string, unknown>,
): void => {
  if (!started || !isAllowed()) return;
  posthog.capture(event, properties);
};

export const trackPageview = (path: string): void => {
  track("$pageview", { path, $current_url: stripQuery(window.location.href) });
};

/** Distinct id is the internal user id, never the email. */
export const identifyUser = (
  userId: string,
  properties?: Record<string, unknown>,
): void => {
  if (!started || !isAllowed()) return;
  posthog.identify(userId, properties);
};

export const resetAnalytics = (): void => {
  if (!started) return;
  posthog.reset();
};
