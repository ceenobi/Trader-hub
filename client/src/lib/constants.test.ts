import { describe, expect, it } from "vitest";
import {
  PRIVACY_EMAIL,
  ROLE_LABELS,
  STORE_CATEGORY_LABELS,
  STORE_CATEGORY_OPTIONS,
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
  footerLinks,
  sideBarLinks,
} from "./constants";

describe("navigation and support constants", () => {
  it("publishes the support and privacy addresses", () => {
    expect(SUPPORT_EMAIL).toBe("support@ownashop.com");
    expect(PRIVACY_EMAIL).toBe("privacy@ownashop.com");
    expect(SUPPORT_PHONE).toMatch(/^\+\d+$/);
  });

  it("keeps sidebar groups and links unique and complete", () => {
    expect(sideBarLinks.map((group) => group.id)).toEqual([
      "home",
      "sell",
      "stock",
      "buy",
      "money",
      "support",
    ]);
    const hrefs = sideBarLinks.flatMap((group) =>
      group.children.map((child) => child.href),
    );
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const group of sideBarLinks) {
      expect(group.title.length).toBeGreaterThan(0);
      expect(group.children.length).toBeGreaterThan(0);
      for (const child of group.children) {
        expect(child.name.length).toBeGreaterThan(0);
        expect(child.href.startsWith("/dashboard")).toBe(true);
        expect(child.icon).toBeTruthy();
      }
    }
  });

  it("defines footer links and label maps for every role and category", () => {
    expect(footerLinks).toHaveLength(4);
    expect(ROLE_LABELS).toEqual({
      owner: "Owner",
      manager: "Manager",
      staff: "Staff",
    });
    expect(Object.keys(STORE_CATEGORY_LABELS)).toContain("fabrics");
    expect(Object.keys(STORE_CATEGORY_LABELS)).toContain("services");
    expect(Object.keys(STORE_CATEGORY_LABELS)).toHaveLength(20);
    expect(STORE_CATEGORY_OPTIONS).toHaveLength(20);
    expect(STORE_CATEGORY_OPTIONS[0]).toEqual({
      id: "fabrics",
      name: "Fabrics",
    });
  });
});
