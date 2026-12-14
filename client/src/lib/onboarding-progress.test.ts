import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OnboardingProgress } from "./onboarding-progress";

const PROGRESS_KEY = "ownashop:onboarding:progress";
const LEGACY_KEY = "ownashop:onboarding:storeId";
const DAY = 24 * 60 * 60 * 1000;

class MemoryStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

const loadProgress = async () => {
  vi.resetModules();
  return import("./onboarding-progress");
};

describe("onboarding progress", () => {
  let local: MemoryStorage;
  let session: MemoryStorage;

  beforeEach(() => {
    local = new MemoryStorage();
    session = new MemoryStorage();
    vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("round-trips step, draft, owner, and timestamp", async () => {
    const { readOnboardingProgress, writeOnboardingProgress } =
      await loadProgress();
    writeOnboardingProgress({
      step: 2,
      draft: {
        businessName: "Ada Stores",
        category: ["provision"],
        store: { shop: "shop", location: "Aba" },
      },
      ownerId: "user-a",
    });
    const saved = readOnboardingProgress("user-a");
    expect(saved?.step).toBe(2);
    expect(saved?.draft.businessName).toBe("Ada Stores");
    expect(saved?.draft.store?.shop).toBe("shop");
    expect(saved?.updatedAt).toBeGreaterThan(0);
  });

  it("hides a draft saved by another account", async () => {
    const { readOnboardingProgress, writeOnboardingProgress } =
      await loadProgress();
    writeOnboardingProgress({ step: 2, draft: {}, ownerId: "user-b" });
    expect(readOnboardingProgress("user-a")).toBeNull();
    expect(readOnboardingProgress("user-b")?.step).toBe(2);
  });

  it("purges expired drafts, even another account's", async () => {
    const { readOnboardingProgress, writeOnboardingProgress } =
      await loadProgress();
    writeOnboardingProgress({ step: 3, draft: {}, ownerId: "user-b" });
    const record = JSON.parse(
      local.getItem(PROGRESS_KEY) ?? "{}",
    ) as OnboardingProgress;
    local.setItem(
      PROGRESS_KEY,
      JSON.stringify({ ...record, updatedAt: Date.now() - 31 * DAY }),
    );
    expect(readOnboardingProgress("user-a")).toBeNull();
    expect(local.getItem(PROGRESS_KEY)).toBeNull();
  });

  it("ignores corrupt records", async () => {
    const { readOnboardingProgress } = await loadProgress();
    local.setItem(PROGRESS_KEY, "{broken");
    expect(readOnboardingProgress("user-a")).toBeNull();
    local.setItem(PROGRESS_KEY, JSON.stringify({ step: 9 }));
    expect(readOnboardingProgress("user-a")).toBeNull();
  });

  it("migrates the legacy session store id", async () => {
    const { readOnboardingProgress } = await loadProgress();
    session.setItem(LEGACY_KEY, "store-1");
    const saved = readOnboardingProgress("user-a");
    expect(saved?.storeId).toBe("store-1");
    expect(Date.now() - (saved?.updatedAt ?? 0)).toBeLessThan(1000);
  });

  it("clears both the progress and the legacy key", async () => {
    const { clearOnboardingProgress, writeOnboardingProgress } =
      await loadProgress();
    writeOnboardingProgress({ step: 1, draft: {}, ownerId: "user-a" });
    session.setItem(LEGACY_KEY, "store-1");
    clearOnboardingProgress();
    expect(local.getItem(PROGRESS_KEY)).toBeNull();
    expect(session.getItem(LEGACY_KEY)).toBeNull();
  });
});
