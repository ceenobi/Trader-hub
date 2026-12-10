import type { TenantRole } from "@/types";
import {
  Box,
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
    id: "money",
    title: "Money",
    children: [
      {
        name: "Payments",
        href: "/dashboard/payments",
        icon: CreditCard,
      },
      {
        name: "Account",
        href: "/dashboard/account",
        icon: Settings,
      },
    ],
  },
];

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