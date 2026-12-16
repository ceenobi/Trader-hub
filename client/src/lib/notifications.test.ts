import { describe, expect, it } from "vitest";
import { navKeyForPath, badgeCountForPath } from "./notifications";
import type { AppNotification } from "@/types";

const notification = (
  navKey: AppNotification["navKey"],
  count: number,
): AppNotification => ({
  id: `${navKey}-${count}`,
  navKey,
  title: "Test",
  description: "Test",
  href: "/dashboard",
  count,
  tone: "info",
});

describe("notification nav mapping", () => {
  it("maps dashboard paths to their badge key", () => {
    expect(navKeyForPath("/dashboard/products")).toBe("products");
    expect(navKeyForPath("/dashboard/products/123")).toBe("products");
    expect(navKeyForPath("/dashboard/transfers")).toBe("transfers");
    expect(navKeyForPath("/dashboard/invoices/abc")).toBe("invoices");
    expect(navKeyForPath("/dashboard/settings/billing")).toBe("settings");
  });

  it("returns null for paths without a badge", () => {
    expect(navKeyForPath("/dashboard")).toBeNull();
    expect(navKeyForPath("/dashboard/customers")).toBeNull();
    expect(navKeyForPath("/")).toBeNull();
  });

  it("sums counts only for the matching nav key", () => {
    const items = [
      notification("products", 2),
      notification("products", 3),
      notification("invoices", 4),
    ];
    expect(badgeCountForPath("/dashboard/products", items)).toBe(5);
    expect(badgeCountForPath("/dashboard/invoices", items)).toBe(4);
    expect(badgeCountForPath("/dashboard/settings", items)).toBe(0);
    expect(badgeCountForPath("/dashboard/customers", items)).toBe(0);
  });
});
