import { describe, expect, it } from "vitest";
import { sideBarLinks } from "./constants";
import {
  buildSearchGroups,
  filterPages,
  flattenResults,
  navPages,
} from "./global-search";
import type {
  CustomerSummary,
  InvoiceSummary,
  ProductListItem,
  TenantRole,
} from "@/types";

const customer = {
  _id: "c1",
  name: "Chinedu Okafor",
  phone: "+2348012345001",
  balanceKobo: 8_300_000,
} as CustomerSummary;

const settledCustomer = {
  _id: "c2",
  name: "Ngozi Balogun",
  phone: "+2348012345002",
  balanceKobo: 0,
} as CustomerSummary;

const product = {
  _id: "p1",
  name: "Ankara Wax/Print",
  category: "fabrics",
  sellingUnit: "yard",
  quantityInStock: 12,
} as ProductListItem;

const invoice = {
  _id: "i1",
  number: "INV-0042",
  customer: { name: "Chinedu Okafor", phone: "+2348012345001" },
  totalKobo: 12_450_000,
} as InvoiceSummary;

describe("navPages", () => {
  it("flattens the sidebar with its section as the detail", () => {
    const pages = navPages(sideBarLinks, "owner");
    expect(pages[0]).toEqual({
      id: "page:/dashboard",
      label: "Home",
      detail: "Overview",
      href: "/dashboard",
    });
    expect(pages.map((page) => page.href)).toContain("/dashboard/products");
  });

  it("hides the profit reports from staff, like the sidebar does", () => {
    const hrefs = (role?: TenantRole) =>
      navPages(sideBarLinks, role).map((page) => page.href);
    expect(hrefs("staff")).not.toContain("/dashboard/reports");
    expect(hrefs("manager")).toContain("/dashboard/reports");
    expect(hrefs("owner")).toContain("/dashboard/reports");
  });
});

describe("filterPages", () => {
  const pages = navPages(sideBarLinks, "owner");

  it("returns every page for an empty query", () => {
    expect(filterPages(pages, "   ")).toHaveLength(pages.length);
  });

  it("matches a page name case-insensitively", () => {
    expect(filterPages(pages, "invoice").map((page) => page.label)).toEqual([
      "Invoices",
    ]);
  });

  it("matches the section too, so 'money' finds payments and settings", () => {
    const labels = filterPages(pages, "money").map((page) => page.label);
    expect(labels).toEqual(
      expect.arrayContaining(["Payments", "Reports", "Settings"]),
    );
  });

  it("returns nothing when no page matches", () => {
    expect(filterPages(pages, "zzz")).toEqual([]);
  });
});

describe("buildSearchGroups", () => {
  const pages = filterPages(navPages(sideBarLinks, "owner"), "invoice");

  it("orders records before pages and drops empty groups", () => {
    const groups = buildSearchGroups({
      customers: [customer],
      products: [],
      invoices: [invoice],
      pages,
    });
    expect(groups.map((group) => group.id)).toEqual([
      "customers",
      "invoices",
      "pages",
    ]);
  });

  it("describes a customer by phone and what they owe", () => {
    const [group] = buildSearchGroups({
      customers: [customer, settledCustomer],
      products: [],
      invoices: [],
      pages: [],
    });
    expect(group.items[0].detail).toMatch(/^\+2348012345001 · ₦.* owing$/);
    expect(group.items[0].href).toBe("/dashboard/customers/c1");
    expect(group.items[1].detail).toBe("+2348012345002");
  });

  it("links products with their name in the path and shows stock", () => {
    const [group] = buildSearchGroups({
      customers: [],
      products: [product],
      invoices: [],
      pages: [],
    });
    expect(group.items[0].href).toBe(
      "/dashboard/products/p1/Ankara%20Wax%2FPrint",
    );
    expect(group.items[0].detail).toBe("fabrics · 12 yard in stock");
  });

  it("describes an invoice by customer and total", () => {
    const [group] = buildSearchGroups({
      customers: [],
      products: [],
      invoices: [invoice],
      pages: [],
    });
    expect(group.items[0].label).toBe("INV-0042");
    expect(group.items[0].detail).toMatch(/^Chinedu Okafor · ₦/);
    expect(group.items[0].href).toBe("/dashboard/invoices/i1");
  });
});

describe("flattenResults", () => {
  it("keeps display order for keyboard navigation", () => {
    const groups = buildSearchGroups({
      customers: [customer],
      products: [product],
      invoices: [invoice],
      pages: filterPages(navPages(sideBarLinks, "owner"), "invoice"),
    });
    expect(flattenResults(groups).map((item) => item.id)).toEqual([
      "customer:c1",
      "product:p1",
      "invoice:i1",
      "page:/dashboard/invoices",
    ]);
  });
});
