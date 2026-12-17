import { Link, useLocation } from "react-router";
import { Menu } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { cn } from "@/lib/utils";
import { anchorHref, focusRing, trackCta } from "@/lib/marketing";

const navLinks = [
  { label: "Features", href: "#features" },
  { label: "Pricing", href: "#pricing" },
  { label: "FAQ", href: "#faq" },
];

/** The public site header, shared by the home, about and contact pages. */
export function MarketingNav() {
  const { pathname } = useLocation();

  return (
    <header className="sticky top-0 z-40 border-b border-border-soft/80 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          to="/"
          className={cn("flex items-center gap-2 rounded-lg", focusRing)}
        >
          <img
            src="/logo-green.svg"
            alt=""
            className="h-7 w-auto dark:brightness-0 dark:invert"
          />
          <span className="font-heading text-title font-semibold text-mainBlack">
            Ownashop
          </span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={anchorHref(pathname, link.href)}
              className={cn(
                "rounded-full px-3 py-2 text-body font-medium text-softGray transition-colors hover:bg-surface-subtle hover:text-mainBlack",
                focusRing,
              )}
            >
              {link.label}
            </a>
          ))}
          <Link
            to="/auth/login"
            className={cn(
              "rounded-full px-3 py-2 text-body font-medium text-mainBlack transition-colors hover:bg-surface-subtle",
              focusRing,
            )}
          >
            Sign in
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          <ButtonLink
            to="/auth/register"
            onClick={() => trackCta("nav")}
            className="min-h-10 rounded-full bg-primary px-4 text-primary-foreground hover:bg-primary/90"
          >
            Start free
          </ButtonLink>

          <details className="group relative md:hidden">
            <summary
              aria-label="Open menu"
              className={cn(
                "grid size-11 cursor-pointer list-none place-items-center rounded-full border border-border-soft text-mainBlack [&::-webkit-details-marker]:hidden",
                focusRing,
              )}
            >
              <Menu className="size-5" />
            </summary>
            <div className="absolute right-0 top-12 w-56 rounded-2xl border border-border-soft bg-card p-2 shadow-overlay">
              {navLinks.map((link) => (
                <a
                  key={link.href}
                  href={anchorHref(pathname, link.href)}
                  className="block rounded-xl px-3 py-3 text-body font-medium text-mainBlack hover:bg-surface-subtle"
                >
                  {link.label}
                </a>
              ))}
              <Link
                to="/about"
                className="block rounded-xl px-3 py-3 text-body font-medium text-mainBlack hover:bg-surface-subtle"
              >
                About us
              </Link>
              <Link
                to="/contact"
                className="block rounded-xl px-3 py-3 text-body font-medium text-mainBlack hover:bg-surface-subtle"
              >
                Contact
              </Link>
              <Link
                to="/auth/login"
                className="block rounded-xl px-3 py-3 text-body font-medium text-mainBlack hover:bg-surface-subtle"
              >
                Sign in
              </Link>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
