const CONSENT_KEY = "ownashop:consent";

/** Fired whenever the visitor saves new consent choices. */
export const CONSENT_CHANGED_EVENT = "ownashop:consent-changed";
/** Fired by a "Cookie preferences" control to reopen the banner. */
export const CONSENT_OPEN_EVENT = "ownashop:consent-open";

export type ConsentPreferences = {
  /** PostHog product analytics. Never enabled without an explicit choice. */
  analytics: boolean;
};

/** Keeps a choice usable when the browser blocks storage. */
let memoryConsent: ConsentPreferences | null = null;

/**
 * The saved choice, or null when the visitor has not decided yet. A missing
 * or corrupt record is treated as "no decision", never as consent.
 */
export const readConsent = (): ConsentPreferences | null => {
  if (typeof window === "undefined") return null;
  if (memoryConsent) return memoryConsent;
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { analytics?: unknown };
    if (typeof parsed.analytics !== "boolean") return null;
    return { analytics: parsed.analytics };
  } catch {
    return null;
  }
};

export const writeConsent = (preferences: ConsentPreferences): void => {
  if (typeof window === "undefined") return;
  memoryConsent = preferences;
  try {
    window.localStorage.setItem(
      CONSENT_KEY,
      JSON.stringify({ ...preferences, updatedAt: Date.now() }),
    );
  } catch {
    // Blocked storage: the in-memory copy still applies to this page load.
  }
  window.dispatchEvent(new Event(CONSENT_CHANGED_EVENT));
};

/** Reopens the banner so consent can be changed or withdrawn. */
export const openConsentPreferences = (): void => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
};
