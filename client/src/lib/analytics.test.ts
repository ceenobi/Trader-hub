import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const posthogMock = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  reset: vi.fn(),
  optIn: vi.fn(),
  optOut: vi.fn(),
}));

vi.mock("posthog-js", () => ({
  default: {
    init: posthogMock.init,
    capture: posthogMock.capture,
    identify: posthogMock.identify,
    reset: posthogMock.reset,
    opt_in_capturing: posthogMock.optIn,
    opt_out_capturing: posthogMock.optOut,
  },
}));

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

describe("privacy-gated analytics", () => {
  let storage: MemoryStorage;
  let listeners: Map<string, Array<() => void>>;
  let windowStub: {
    localStorage: MemoryStorage;
    location: { pathname: string; href: string };
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
    dispatchEvent: ReturnType<typeof vi.fn>;
  };

  const loadAnalytics = async () => {
    vi.resetModules();
    return import("./analytics");
  };

  const grantConsent = () => {
    storage.setItem(
      "ownashop:consent",
      JSON.stringify({
        essential: true,
        analytics: true,
        updatedAt: Date.now(),
        version: 1,
      }),
    );
  };

  beforeEach(() => {
    storage = new MemoryStorage();
    listeners = new Map();
    windowStub = {
      localStorage: storage,
      location: { pathname: "/dashboard", href: "https://ownashop.com/dashboard?token=secret" },
      addEventListener: vi.fn((event: string, listener: () => void) => {
        listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      }),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    };
    vi.stubGlobal("window", windowStub);
    vi.stubEnv("VITE_POSTHOG_KEY", "phc_test");
    vi.stubEnv("DEV", false);
    for (const fn of Object.values(posthogMock)) fn.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("does not start until consent is saved, then captures safe events", async () => {
    const analytics = await loadAnalytics();
    expect(analytics.analyticsEnabled).toBe(true);

    analytics.initAnalytics();
    expect(posthogMock.init).not.toHaveBeenCalled();
    analytics.track("test_event", { plan: "starter" });
    analytics.identifyUser("user-1", { role: "owner" });
    expect(posthogMock.capture).not.toHaveBeenCalled();
    expect(posthogMock.identify).not.toHaveBeenCalled();

    grantConsent();
    for (const listener of listeners.get("ownashop:consent-changed") ?? []) {
      listener();
    }
    expect(posthogMock.init).toHaveBeenCalledWith(
      "phc_test",
      expect.objectContaining({
        capture_pageview: false,
        autocapture: false,
        disable_session_recording: true,
        disable_surveys: true,
      }),
    );
    expect(posthogMock.optIn).toHaveBeenCalled();
    // The page loaded before consent, so it is counted once consent arrives.
    expect(posthogMock.capture).toHaveBeenCalledWith(
      "$pageview",
      expect.objectContaining({
        path: "/dashboard",
        $current_url: "https://ownashop.com/dashboard",
      }),
    );

    analytics.track("invoice_created", { storeId: "s1" });
    expect(posthogMock.capture).toHaveBeenLastCalledWith("invoice_created", {
      storeId: "s1",
    });
    analytics.identifyUser("user-1", { role: "owner" });
    expect(posthogMock.identify).toHaveBeenCalledWith("user-1", {
      role: "owner",
    });
    analytics.trackPageview("/dashboard/invoices?email=a@b.com");
    expect(posthogMock.capture).toHaveBeenLastCalledWith(
      "$pageview",
      expect.objectContaining({
        path: "/dashboard/invoices?email=a@b.com",
      }),
    );
  });

  it("stops and resets when consent is withdrawn", async () => {
    grantConsent();
    const analytics = await loadAnalytics();
    analytics.initAnalytics();
    expect(posthogMock.init).toHaveBeenCalledTimes(1);

    storage.removeItem("ownashop:consent");
    for (const listener of listeners.get("ownashop:consent-changed") ?? []) {
      listener();
    }
    expect(posthogMock.reset).toHaveBeenCalled();
    expect(posthogMock.optOut).toHaveBeenCalled();

    analytics.track("after_withdrawal");
    expect(posthogMock.capture).not.toHaveBeenCalled();
  });

  it("stays disabled when no PostHog key is configured", async () => {
    vi.stubEnv("VITE_POSTHOG_KEY", "");
    grantConsent();
    const analytics = await loadAnalytics();
    expect(analytics.analyticsEnabled).toBe(false);
    analytics.initAnalytics();
    expect(posthogMock.init).not.toHaveBeenCalled();
  });
});
