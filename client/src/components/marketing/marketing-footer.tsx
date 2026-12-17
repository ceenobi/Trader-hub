import { Link, useLocation } from "react-router";
import { Banknote } from "lucide-react";
import { cn } from "@/lib/utils";
import { anchorHref, focusRing } from "@/lib/marketing";

/** The public site footer, shared by every marketing page. */
export function MarketingFooter() {
  const { pathname } = useLocation();

  const columns = [
    {
      title: "Product",
      links: [
        { label: "Features", href: "#features" },
        { label: "Pricing", href: "#pricing" },
        { label: "FAQ", href: "#faq" },
      ],
    },
    {
      title: "Company",
      links: [
        { label: "About us", href: "/about" },
        { label: "Contact", href: "/contact" },
      ],
    },
    {
      title: "Account",
      links: [
        { label: "Create account", href: "/auth/register" },
        { label: "Sign in", href: "/auth/login" },
      ],
    },
    {
      title: "Legal",
      links: [
        { label: "Terms of service", href: "/terms" },
        { label: "Privacy policy", href: "/privacy" },
        { label: "Cookie policy", href: "/cookies" },
        { label: "Service status", href: "/status" },
      ],
    },
  ];

  return (
    <footer className="border-t border-border-soft bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-[1.5fr_repeat(4,1fr)]">
          <div>
            <Link to="/" className="flex items-center gap-2">
              <img
                src="/logo-green.svg"
                alt=""
                className="h-7 w-auto dark:brightness-0 dark:invert"
              />
              <span className="font-heading text-title font-semibold text-mainBlack">
                Ownashop
              </span>
            </Link>
            <p className="mt-3 max-w-xs text-body leading-6 text-softGray">
              Every naira accounted for. Stock, bills, customers and payments
              for Nigerian wholesale traders.
            </p>
            <p className="mt-3 text-micro text-softGray">
              1 Awoyokun Street, Onipanu, Lagos, Nigeria
            </p>
          </div>
          {columns.map((column) => (
            <div key={column.title}>
              <p className="text-caption font-semibold uppercase tracking-wide text-mainBlack">
                {column.title}
              </p>
              <ul className="mt-3 space-y-2">
                {column.links.map((link) => (
                  <li key={link.label}>
                    {link.href.startsWith("#") ? (
                      <a
                        href={anchorHref(pathname, link.href)}
                        className={cn(
                          "rounded text-body text-softGray transition-colors hover:text-mainBlack",
                          focusRing,
                        )}
                      >
                        {link.label}
                      </a>
                    ) : (
                      <Link
                        to={link.href}
                        className={cn(
                          "rounded text-body text-softGray transition-colors hover:text-mainBlack",
                          focusRing,
                        )}
                      >
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-8 flex flex-col gap-2 border-t border-border-soft pt-5 text-micro text-softGray sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 Ownashop. Lagos, Nigeria.</p>
          <p className="flex items-center gap-1.5">
            <Banknote className="size-3.5" />
            Payments processed by Paystack.
          </p>
        </div>
      </div>
    </footer>
  );
}
