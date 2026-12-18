import type { StoreCategory, TenantRole } from "@/types";
import {
  Box,
  Building2,
  ChartColumn,
  CircleHelp,
  ClipboardList,
  CreditCard,
  LayoutGridCircles,
  MapPin,
  Settings,
  StickyNote,
  UserGroup,
  Van,
  type LucideIcon,
} from "lucide-react";

export type SidebarLinkItem = {
  name: string;
  href: string;
  icon: LucideIcon;
};

export type SidebarLinkGroup = {
  id: string;
  title: string;
  children: SidebarLinkItem[];
};

export type SidebarNavItem = SidebarLinkGroup | SidebarLinkItem;

export const sideBarLinks: SidebarLinkGroup[] = [
  {
    id: "home",
    title: "Overview",
    children: [
      {
        name: "Home",
        href: "/dashboard",
        icon: LayoutGridCircles,
      },
    ],
  },
  {
    id: "sell",
    title: "Sell",
    children: [
      {
        name: "Invoices",
        href: "/dashboard/invoices",
        icon: StickyNote,
      },
      {
        name: "Customers",
        href: "/dashboard/customers",
        icon: UserGroup,
      },
    ],
  },
  {
    id: "stock",
    title: "Stock",
    children: [
      {
        name: "Products",
        href: "/dashboard/products",
        icon: Box,
      },
      {
        name: "Locations",
        href: "/dashboard/locations",
        icon: MapPin,
      },
      {
        name: "Transfers",
        href: "/dashboard/transfers",
        icon: Van,
      },
    ],
  },
  {
    id: "buy",
    title: "Buy",
    children: [
      {
        name: "Suppliers",
        href: "/dashboard/suppliers",
        icon: Building2,
      },
      {
        name: "Purchase orders",
        href: "/dashboard/purchase-orders",
        icon: ClipboardList,
      },
    ],
  },
  {
    id: "money",
    title: "Money",
    children: [
      {
        name: "Payments",
        href: "/dashboard/payments",
        icon: CreditCard,
      },
      {
        name: "Reports",
        href: "/dashboard/reports",
        icon: ChartColumn,
      },
      {
        name: "Settings",
        href: "/dashboard/settings",
        icon: Settings,
      },
    ],
  },
  {
    id: "support",
    title: "Support",
    children: [
      {
        name: "Help",
        href: "/dashboard/help",
        icon: CircleHelp,
      },
    ],
  },
];

/**
 * Where Help and Support sends people. Change these in one place when a
 * dedicated support address or line changes.
 */
export const SUPPORT_EMAIL = "support@ownashop.com";
export const SUPPORT_PHONE = "+2348090909090";

/**
 * Where data-protection requests go. A separate address from support so a right
 * to access or erasure request is not lost in product questions.
 */
export const PRIVACY_EMAIL = "privacy@ownashop.com";

export const footerLinks: SidebarLinkItem[] = [
  {
    name: "Home",
    href: "/dashboard",
    icon: LayoutGridCircles,
  },
  {
    name: "Stock",
    href: "/dashboard/products",
    icon: Box,
  },
  {
    name: "Invoices",
    href: "/dashboard/invoices",
    icon: StickyNote,
  },
  {
    name: "Customers",
    href: "/dashboard/customers",
    icon: UserGroup,
  },
];


export const ROLE_LABELS: Record<TenantRole, string> = {
  owner: "Owner",
  manager: "Manager",
  staff: "Staff",
};
export const STORE_CATEGORY_LABELS: Record<StoreCategory, string> = {
  fabrics: "Fabrics",
  electronics: "Electronics",
  phones: "Phones & accessories",
  provision: "Provisions",
  fashion: "Fashion & clothing",
  footwear: "Footwear",
  bags: "Bags & luggage",
  cosmetics: "Beauty & cosmetics",
  jewelry: "Jewelry & watches",
  foodstuff: "Foodstuff",
  beverages: "Drinks & beverages",
  home: "Home & living",
  furniture: "Furniture",
  hardware: "Hardware & tools",
  building: "Building materials",
  automotive: "Auto parts",
  pharmacy: "Health & pharmacy",
  stationery: "Stationery",
  agriculture: "Farm produce",
  services: "Services",
};

/**
 * The business-category list as select options. Derived from the labels so the
 * settings profile and the product form always offer the same vocabulary.
 */
export const STORE_CATEGORY_OPTIONS: Array<{ id: StoreCategory; name: string }> =
  (Object.keys(STORE_CATEGORY_LABELS) as StoreCategory[]).map((id) => ({
    id,
    name: STORE_CATEGORY_LABELS[id],
  }));
