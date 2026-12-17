import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router";
import { sideBarLinks } from "@/lib/constants";
import { cn } from "@/lib/utils";

const matchesPath = (href: string, pathname: string): boolean =>
  href === "/dashboard"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);

/**
 * Compact dashboard switcher for screens without the sidebar. It shows only
 * the siblings of the section the current page belongs to (for example
 * Products / Locations / Transfers while anywhere under Stock) and highlights
 * the active item.
 */
export default function DashboardMobileNav() {
  const { pathname } = useLocation();
  const navRef = useRef<HTMLElement>(null);

  const activeGroup = sideBarLinks.find((group) =>
    group.children.some((link) => matchesPath(link.href, pathname)),
  );
  const navLinks = activeGroup?.children ?? [];

  // Keep the active pill visible when the row overflows on a small screen.
  useEffect(() => {
    navRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname]);

  if (navLinks.length === 0) return null;

  return (
    <nav
      aria-label={`${activeGroup?.title ?? "Dashboard"} sections`}
      className="sticky top-14 z-20 border-b border-border-soft bg-background/95 py-2 backdrop-blur lg:hidden"
      ref={navRef}
    >
      <div className="overflow-x-auto px-4 scrollbar-none [&::-webkit-scrollbar]:hidden">
        <ul className="inline-flex min-w-full items-center gap-1 rounded-full bg-brand-soft p-1 dark:bg-mainGreen/10">
          {navLinks.map((link) => (
            <li className="shrink-0 flex-1" key={link.href}>
              <NavLink
                className={({ isActive }) =>
                  cn(
                    "flex h-11 items-center justify-center rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen",
                    isActive
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-softGray hover:text-mainBlack",
                  )
                }
                end={link.href === "/dashboard"}
                to={link.href}
              >
                {link.name}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
