import type { StoreCategory, StoreLocationType } from "@/types";

const PROGRESS_KEY = "ownashop:onboarding:progress";
const LEGACY_STORE_KEY = "ownashop:onboarding:storeId";

export type OnboardingStep = 1 | 2 | 3 | 4;

export type OnboardingDraft = {
  businessName?: string;
  category?: StoreCategory[];
  address?: string;
  store?: {
    shop: StoreLocationType;
    location: string;
    landmark: string;
  };
};

export type OnboardingProgress = {
  step: OnboardingStep;
  draft: OnboardingDraft;
  storeId?: string;
  checkoutReference?: string;
  updatedAt: number;
};

const isStep = (value: unknown): value is OnboardingStep =>
  value === 1 || value === 2 || value === 3 || value === 4;

/** Read saved progress, migrating the older sessionStorage-only store ID. */
export const readOnboardingProgress = (): OnboardingProgress | null => {
  if (typeof window === "undefined") return null;

  let progress: OnboardingProgress | null = null;
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OnboardingProgress>;
      if (isStep(parsed.step)) {
        progress = {
          step: parsed.step,
          draft: (parsed.draft ?? {}) as OnboardingDraft,
          storeId:
            typeof parsed.storeId === "string" ? parsed.storeId : undefined,
          checkoutReference:
            typeof parsed.checkoutReference === "string"
              ? parsed.checkoutReference
              : undefined,
          updatedAt:
            typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
        };
      }
    }
  } catch {
    // Corrupt or unavailable storage should never block onboarding.
  }

  if (!progress?.storeId) {
    const legacyStoreId = window.sessionStorage.getItem(LEGACY_STORE_KEY);
    if (legacyStoreId) {
      progress = {
        ...(progress ?? { step: 1, draft: {}, updatedAt: 0 }),
        storeId: legacyStoreId,
      };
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
