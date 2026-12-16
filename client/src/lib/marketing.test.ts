import { afterEach, describe, expect, it, vi } from "vitest";

const trackMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/analytics", () => ({
  track: trackMock,
}));

import { anchorHref, focusRing, trackCta } from "./marketing";

describe("marketing helpers", () => {
  afterEach(() => {
    trackMock.mockReset();
  });

  it("uses an in-page anchor on the homepage and links back elsewhere", () => {
    expect(anchorHref("/", "#features")).toBe("#features");
    expect(anchorHref("/pricing", "#features")).toBe("/#features");
    expect(anchorHref("/auth/login", "#pricing")).toBe("/#pricing");
  });

  it("tracks CTA clicks without amounts or personal information", () => {
    trackCta("hero");
    expect(trackMock).toHaveBeenLastCalledWith("marketing_cta_clicked", {
      location: "hero",
    });

    trackCta("pricing", "starter");
    expect(trackMock).toHaveBeenLastCalledWith("marketing_cta_clicked", {
      location: "pricing",
      plan: "starter",
    });
    expect(focusRing).toContain("focus-visible:outline");
  });
});
