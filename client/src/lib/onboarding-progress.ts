import type { StoreCategory, StoreLocationType } from "@/types";

const PROGRESS_KEY = "ownashop:onboarding:progress";
const LEGACY_STORE_KEY = "ownashop:onboarding:storeId";
// Drafts hold business details, so old ones expire instead of lingering.
const PROGRESS_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type OnboardingStep = 1 | 2 | 3 | 4;

export type OnboardingStoreDraft = Partial<{
  shop: StoreLocationType;
  location: string;
  landmark: string;
}>;

export type OnboardingDraft = {
  businessName?: string;
  category?: StoreCategory[];
  address?: string;
  store?: OnboardingStoreDraft;
};

export type OnboardingProgress = {
  step: OnboardingStep;
  draft: OnboardingDraft;
  storeId?: string;
  checkoutReference?: string;
  /** Account that saved the draft; another account must not resume it. */
  ownerId?: string;
  updatedAt: number;
};

const isStep = (value: unknown): value is OnboardingStep =>
  value === 1 || value === 2 || value === 3 || value === 4;

/** Read saved progress, migrating the older sessionStorage-only store ID. */
export const readOnboardingProgress = (
  ownerId?: string,
): OnboardingProgress | null => {
  if (typeof window === "undefined") return null;

  let progress: OnboardingProgress | null = null;
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OnboardingProgress>;
      if (isStep(parsed.step)) {
        progress = {
          step: parsed.step,
          draft:
            parsed.draft &&
            typeof parsed.draft === "object" &&
            !Array.isArray(parsed.draft)
              ? parsed.draft
              : {},
          storeId:
            typeof parsed.storeId === "string" ? parsed.storeId : undefined,
          checkoutReference:
            typeof parsed.checkoutReference === "string"
              ? parsed.checkoutReference
              : undefined,
          ownerId:
            typeof parsed.ownerId === "string" ? parsed.ownerId : undefined,
          updatedAt:
            typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
        };
      }
    }
  } catch {
    // Corrupt or unavailable storage should never block onboarding.
  }

  if (progress) {
    // Expiry runs first: an old draft is purged even when it belongs to
    // another account and that account never comes back.
    if (Date.now() - progress.updatedAt > PROGRESS_MAX_AGE_MS) {
      try {
        window.localStorage.removeItem(PROGRESS_KEY);
        window.sessionStorage.removeItem(LEGACY_STORE_KEY);
      } catch {
        // Nothing to clean up if storage is unavailable.
      }
      return null;
    }

    // A shared browser must not resume another account's draft. Keep the
    // record for its owner, but drop the unowned legacy store ID.
    if (ownerId && progress.ownerId && progress.ownerId !== ownerId) {
      try {
        window.sessionStorage.removeItem(LEGACY_STORE_KEY);
      } catch {
        // Blocked storage should never break onboarding.
      }
      return null;
    }
  }

  if (!progress?.storeId) {
    try {
      const legacyStoreId = window.sessionStorage.getItem(LEGACY_STORE_KEY);
      if (legacyStoreId) {
        progress = {
          ...(progress ?? { step: 1, draft: {}, updatedAt: Date.now() }),
          storeId: legacyStoreId,
        };
      }
    } catch {
      // Blocked storage should never break onboarding.
    }
  }

  return progress;
};

export const writeOnboardingProgress = (
  progress: Omit<OnboardingProgress, "updatedAt">,
): void => {
  if (typeof window === "undefined") return;
  const payload: OnboardingProgress = { ...progress, updatedAt: Date.now() };
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(payload));
  } catch {
    // Storage can be full or blocked; the current session still works.
  }
};

export const clearOnboardingProgress = (): void => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PROGRESS_KEY);
    window.sessionStorage.removeItem(LEGACY_STORE_KEY);
  } catch {
    // Nothing to do if storage is unavailable.
  }
};
