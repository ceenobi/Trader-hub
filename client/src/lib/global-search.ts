import { formatKobo } from "@/lib/utils";
import type { SidebarLinkGroup } from "@/lib/constants";
import type {
  CustomerSummary,
  InvoiceSummary,
  ProductListItem,
  TenantRole,
} from "@/types";

export type SearchResultItem = {
  id: string;
  label: string;
  detail?: string;
  href: string;
};

export type SearchResultGroup = {
  id: "customers" | "products" | "invoices" | "pages";
  label: string;
  items: SearchResultItem[];
};

/**
 * Sidebar destinations as searchable pages, with the same rule the sidebar
 * applies: staff do not get the cost/margin reports.
 */
export const navPages = (
  groups: SidebarLinkGroup[],
  tenantRole?: TenantRole,
): SearchResultItem[] =>
  groups.flatMap((group) =>
    group.children
      .filter(
        (child) =>
          child.href !== "/dashboard/reports" || tenantRole !== "staff",
      )
      .map((child) => ({
        id: `page:${child.href}`,
        label: child.name,
        detail: group.title,
        href: child.href,
      })),
  );

/** Matches a page by its own name or its section ("Money" finds Payments). */
export const filterPages = (
  pages: SearchResultItem[],
  query: string,
): SearchResultItem[] => {
  const needle = query.trim().toLowerCase();
  if (!needle) return pages;
  return pages.filter(
    (page) =>
      page.label.toLowerCase().includes(needle) ||
      page.detail?.toLowerCase().includes(needle),
  );
};

/**
 * One ordered list of result groups for the palette: records first (a name or
 * number is usually what the trader is chasing), pages last. Empty groups are
 * dropped so no heading appears with nothing under it.
 */
export const buildSearchGroups = ({
  customers,
  products,
  invoices,
  pages,
}: {
  customers: CustomerSummary[];
  products: ProductListItem[];
  invoices: InvoiceSummary[];
  pages: SearchResultItem[];
}): SearchResultGroup[] => {
  const groups: SearchResultGroup[] = [
    {
      id: "customers",
      label: "Customers",
      items: customers.map((customer) => ({
        id: `customer:${customer._id}`,
        label: customer.name,
        detail:
          customer.balanceKobo > 0
            ? `${customer.phone} · ${formatKobo(customer.balanceKobo)} owing`
            : customer.phone,
        href: `/dashboard/customers/${customer._id}`,
      })),
    },
    {
      id: "products",
      label: "Products",
      items: products.map((product) => ({
        id: `product:${product._id}`,
        label: product.name,
        detail: `${product.category} · ${product.quantityInStock} ${product.sellingUnit} in stock`,
        href: `/dashboard/products/${product._id}/${encodeURIComponent(product.name)}`,
      })),
    },
    {
      id: "invoices",
      label: "Invoices",
      items: invoices.map((invoice) => ({
        id: `invoice:${invoice._id}`,
        label: invoice.number,
        detail: `${invoice.customer.name} · ${formatKobo(invoice.totalKobo)}`,
        href: `/dashboard/invoices/${invoice._id}`,
      })),
    },
    { id: "pages", label: "Pages", items: pages },
  ];

  return groups.filter((group) => group.items.length > 0);
};

/** Display order is also the keyboard order for arrow keys and Enter. */
export const flattenResults = (
  groups: SearchResultGroup[],
): SearchResultItem[] => groups.flatMap((group) => group.items);
