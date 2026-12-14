import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CONSENT_KEY = "ownashop:consent";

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

const loadConsent = async () => {
  vi.resetModules();
  return import("./consent");
};

describe("consent", () => {
  let storage: MemoryStorage;
  let dispatchEvent: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    storage = new MemoryStorage();
    dispatchEvent = vi.fn();
    vi.stubGlobal("window", { localStorage: storage, dispatchEvent });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("treats a missing record as no decision", async () => {
    const { readConsent } = await loadConsent();
    expect(readConsent()).toBeNull();
  });

  it("never treats corrupt or malformed records as consent", async () => {
    const { readConsent } = await loadConsent();
    storage.setItem(CONSENT_KEY, "{broken");
    expect(readConsent()).toBeNull();
    storage.setItem(CONSENT_KEY, JSON.stringify({ analytics: "yes" }));
    expect(readConsent()).toBeNull();
    storage.setItem(CONSENT_KEY, JSON.stringify({}));
    expect(readConsent()).toBeNull();
  });

  it("round-trips a choice and notifies listeners", async () => {
    const { readConsent, writeConsent } = await loadConsent();
    writeConsent({ analytics: true });
    expect(readConsent()).toEqual({ analytics: true });
    expect(JSON.parse(storage.getItem(CONSENT_KEY) ?? "{}").analytics).toBe(true);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
  });

  it("keeps the choice for this page load when storage is blocked", async () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem() {
          throw new Error("blocked");
        },
        setItem() {
          throw new Error("blocked");
        },
      },
      dispatchEvent,
    });
    const { readConsent, writeConsent } = await loadConsent();
    writeConsent({ analytics: false });
    expect(readConsent()).toEqual({ analytics: false });
  });
});
