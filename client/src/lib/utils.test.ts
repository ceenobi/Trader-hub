import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cn,
  formatDate,
  formatDateTime,
  formatKobo,
  formatNaira,
  formatRelativeTime,
  getTimeOfDay,
  queryClient,
} from "./utils";

describe("formatting helpers", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("formats naira without decimals and kobo with decimals only when needed", () => {
    expect(formatNaira(150_000)).toContain("150,000");
    expect(formatKobo(150_000)).toContain("1,500");
    expect(formatKobo(150_000)).not.toContain(".");
    expect(formatKobo(150_050)).toContain("1,500.5");
    expect(formatKobo(123_456)).toContain("1,234.56");
  });

  it("returns a safe fallback for missing or invalid dates", () => {
    expect(formatDate(undefined)).toBe("Not available");
    expect(formatDate("not-a-date")).toBe("Not available");
    expect(formatDateTime(undefined)).toBe("Not available");
    expect(formatDateTime("not-a-date")).toBe("Not available");
    expect(formatDate("2026-12-15T10:00:00.000Z")).toContain("2026");
    expect(formatDateTime("2026-12-15T10:00:00.000Z")).toContain("2026");
    expect(formatDate(new Date("2026-12-15T10:00:00.000Z"))).toContain("2026");
  });

  it("describes relative time across minutes, hours, days and months", () => {
    const now = new Date("2026-12-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    expect(formatRelativeTime(undefined)).toBe("");
    expect(formatRelativeTime("not-a-date")).toBe("");
    expect(formatRelativeTime(new Date(now.getTime() - 20_000))).toBe("just now");
    expect(formatRelativeTime(new Date(now.getTime() - 5 * 60_000))).toBe("5 minutes ago");
    expect(formatRelativeTime(new Date(now.getTime() - 2 * 3_600_000))).toBe("2 hours ago");
    expect(formatRelativeTime(new Date(now.getTime() - 3 * 86_400_000))).toBe("3 days ago");
    expect(formatRelativeTime(new Date(now.getTime() - 65 * 86_400_000))).toBe("2 months ago");
    expect(formatRelativeTime(new Date(now.getTime() - 400 * 86_400_000))).toBe("last year");
    expect(formatRelativeTime(new Date(now.getTime() + 60_000))).toBe("in 1 minute");
  });

  it("greets according to the local hour", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1, 8));
    expect(getTimeOfDay()).toBe("Good morning");
    vi.setSystemTime(new Date(2026, 0, 1, 14));
    expect(getTimeOfDay()).toBe("Good afternoon");
    vi.setSystemTime(new Date(2026, 0, 1, 22));
    expect(getTimeOfDay()).toBe("Good evening");
  });

  it("merges tailwind classes and configures query defaults", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
    expect(queryClient.getDefaultOptions().queries).toMatchObject({
      staleTime: 30_000,
      gcTime: 300_000,
      retry: 1,
    });
  });
});
