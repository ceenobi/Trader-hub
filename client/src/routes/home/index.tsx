import { Link } from "react-router";
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion, type MotionProps } from "framer-motion";
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  Check,
  MapPin,
  Menu,
  MessageCircle,
  Plus,
  WifiOff,
} from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { Skeleton } from "@/components/ui/skeleton";
import { useSubscriptionPlans } from "@/features/subscriptions/api";
import { track } from "@/lib/analytics";
import { cn, formatNaira } from "@/lib/utils";
import { DashboardPreview } from "./dashboard-preview";
import { Reveal } from "./reveal";
import { useReveal } from "./use-reveal";

/**
 * The public marketing page, served at `/`.
 *
 * Structure follows the Figma home page (hero -> dashboard proof -> market
 * language -> features -> numbers -> pricing -> footer), rebuilt with
 * Ownashop's own design tokens and honest copy. Nothing here claims customers,
 * testimonials or numbers the product cannot show.
 */

const navLinks = [
  { label: "Features", href: "#features" },
  { label: "Pricing", href: "#pricing" },
  { label: "FAQ", href: "#faq" },
];

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen";

/**
 * One event for every call to action, with where it was and (for pricing) which
 * plan. Only the location and plan id leave the browser - never a name, email
 * or amount - and nothing is sent unless analytics consent was given.
 */
const trackCta = (location: string, plan?: string) =>
  track("home_cta_clicked", { location, ...(plan ? { plan } : {}) });

function SiteNav() {
  return (
    <header className="sticky top-0 z-40 border-b border-border-soft/80 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          to="/"
          className={cn("flex items-center gap-2 rounded-lg", focusRing)}
        >
          <img src="/logo-green.svg" alt="" className="h-7 w-auto" />
          <span className="font-heading text-title font-semibold text-mainBlack">
            Ownashop
          </span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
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
            className="min-h-10 rounded-full bg-mainGreen px-4 text-white hover:bg-mainGreen/90"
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
                  href={link.href}
                  className="block rounded-xl px-3 py-3 text-body font-medium text-mainBlack hover:bg-surface-subtle"
                >
                  {link.label}
                </a>
              ))}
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

function Hero() {
  return (
    <section className="border-b border-border-soft bg-surface-subtle">
      <div className="mx-auto w-full max-w-6xl px-4 pb-12 pt-14 sm:px-6 sm:pt-20">
        <div className="mx-auto max-w-3xl text-center">
          <Reveal>
            <p className="mx-auto w-fit rounded-full border border-border-soft bg-card px-3 py-1 text-micro font-medium text-softGray">
              For wholesale traders in Nigeria
            </p>
          </Reveal>
          <Reveal delay={0.06}>
            <h1 className="mt-5 font-heading text-display font-semibold leading-[1.08] tracking-tight text-mainBlack sm:text-display-lg">
              Get paid. No fake alerts.
            </h1>
          </Reveal>
          <Reveal delay={0.12}>
            <p className="mx-auto mt-4 max-w-xl text-body-lg text-softGray">
              One invoice, one account number. Your customer pays from their bank
              app, and Ownashop confirms it with the bank - not with a screenshot.
            </p>
          </Reveal>
          <Reveal delay={0.18}>
            <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <ButtonLink
                to="/auth/register"
                onClick={() => trackCta("hero")}
                className="min-h-11 w-full rounded-full bg-mainGreen px-6 text-white hover:bg-mainGreen/90 sm:w-auto"
              >
                Start free for 7 days
                <ArrowRight className="size-4" />
              </ButtonLink>
              <a
                href="#features"
                onClick={() => trackCta("hero-secondary")}
                className={cn(
                  "inline-flex min-h-11 w-full items-center justify-center rounded-full border border-border-soft bg-card px-6 font-medium text-mainBlack transition-colors hover:bg-surface-subtle sm:w-auto",
                  focusRing,
                )}
              >
                See how it works
              </a>
            </div>
          </Reveal>
          <Reveal delay={0.24}>
            <p className="mt-3 text-micro text-softGray">
              No card needed. Every feature on every plan.
            </p>
          </Reveal>
        </div>

        <Reveal className="mx-auto mt-10 max-w-5xl sm:mt-14" delay={0.2}>
          <DashboardPreview />
        </Reveal>
      </div>
    </section>
  );
}

function MarketSection() {
  const { containerProps, itemProps } = useReveal();
  // Portrait cards of the markets the product is built for. Each file is a
  // flattened, resized WebP (424KB for all five) so the section does not cost
  // a trader on mobile data a megabyte to scroll past.
  const markets = [
    {
      name: "Balogun",
      city: "Lagos",
      image: "/markets/balogun.webp",
      wide: true,
    },
    { name: "Alaba", image: "/markets/alaba.webp" },
    { name: "Ariaria", image: "/markets/ariaria.webp" },
    { name: "Kantin Kwari", image: "/markets/kantin-kwari.webp" },
    { name: "Tejuosho", image: "/markets/tejuosho.webp" },
  ];

  return (
    <section className="border-b border-border-soft">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <motion.div
          {...containerProps}
          className="grid gap-5 lg:grid-cols-[1.2fr_1fr] lg:items-end"
        >
          <motion.h2
            {...itemProps}
            className="font-heading text-heading font-semibold tracking-tight text-mainBlack lg:text-display"
          >
            Built for the way your oja trades.
          </motion.h2>
          <motion.p {...itemProps} className="text-body-lg text-softGray">
            The network drops, buyers negotiate, and some customers take goods
            now and pay later. Ownashop is designed around that market, not
            around a Western shop with fixed prices and fast internet.
          </motion.p>
        </motion.div>

        <motion.div
          {...containerProps}
          className="-mx-4 mt-8 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0 lg:gap-6 lg:overflow-visible lg:pb-0"
        >
          {markets.map((market) => (
            <motion.figure
              {...itemProps}
              key={market.name}
              className={cn(
                "relative h-80 shrink-0 snap-start overflow-hidden rounded-2xl bg-brand-forest lg:h-[480px]",
                market.wide
                  ? "w-[78%] sm:w-[46%] lg:w-auto lg:flex-[440]"
                  : "w-[58%] sm:w-[32%] lg:w-auto lg:flex-[170]",
              )}
            >
              <img
                src={market.image}
                alt=""
                loading="lazy"
                className="absolute inset-0 size-full object-cover"
              />
              {market.wide ? (
                <figcaption className="absolute inset-x-3 bottom-3 rounded-xl bg-card/95 px-4 py-2.5 backdrop-blur-sm">
                  <p className="font-heading text-title font-semibold text-mainBlack">
                    {market.name}
                  </p>
                  <p className="text-caption text-softGray">{market.city}</p>
                </figcaption>
              ) : (
                <figcaption className="absolute inset-0 grid place-items-center">
                  <span className="-rotate-90 whitespace-nowrap font-heading text-display-lg font-semibold tracking-tight text-white drop-shadow-lg">
                    {market.name}
                  </span>
                </figcaption>
              )}
            </motion.figure>
          ))}
        </motion.div>
        <p className="mt-2 text-micro text-softGray lg:text-center">
          Sliding through the markets that shaped it.
        </p>
      </div>
    </section>
  );
}

function FeatureCard({
  title,
  children,
  vignette,
  itemProps,
}: {
  title: string;
  children: React.ReactNode;
  vignette: React.ReactNode;
  itemProps?: MotionProps;
}) {
  return (
    <motion.article
      {...itemProps}
      className="flex flex-col rounded-2xl border border-border-soft bg-card p-5 transition-colors hover:border-mainGreen/40"
    >
      <h3 className="font-heading text-title font-semibold text-mainBlack">
        {title}
      </h3>
      <p className="mt-1.5 text-body leading-6 text-softGray">{children}</p>
      <div aria-hidden="true" className="mt-auto pt-5">
        {vignette}
      </div>
    </motion.article>
  );
}

function FeatureGrid() {
  const { containerProps, itemProps } = useReveal();
  // Vignettes are tiny pieces of the real product, so a trader recognises the
  // feature before reading the heading.
  const whatsapp = (
    <div className="rounded-xl border border-border-soft bg-surface-subtle p-3">
      <div className="flex items-center gap-1.5 text-micro font-medium text-softGray">
        <MessageCircle className="size-3.5" />
        WhatsApp
      </div>
      <div className="mt-2 rounded-xl rounded-tl-sm bg-brand-soft px-3 py-2.5 text-micro leading-5 text-mainBlack">
        Hello Ngozi Fabrics, your invoice for Super Wax ×25 is ready. Total{" "}
        <span className="font-semibold">₦305,000</span>. Pay:{" "}
        <span className="underline underline-offset-2">
          ownashop.com/pay/7Kx9Qm
        </span>
        <span className="mt-1 block text-right text-softGray">4:12pm</span>
      </div>
    </div>
  );

  const prices = (
    <div className="rounded-xl border border-border-soft bg-surface-subtle p-3">
      <div className="flex items-center justify-between text-micro">
        <span className="text-softGray">Price for Ngozi Fabrics</span>
        <span className="font-medium text-mainGreen">Bulk buyer</span>
      </div>
      <div className="mt-2 flex gap-0.5 rounded-full border border-border-soft bg-card p-0.5 text-micro">
        {["Retail", "Semi", "Bulk"].map((tier) => (
          <span
            key={tier}
            className={cn(
              "flex-1 rounded-full py-1 text-center",
              tier === "Bulk"
                ? "bg-mainGreen font-medium text-white"
                : "text-softGray",
            )}
          >
            {tier}
          </span>
        ))}
      </div>
      <p className="mt-2 font-heading text-title font-semibold tabular-nums text-mainBlack">
        ₦8,000{" "}
        <span className="text-micro font-normal text-softGray">
          per bundle
        </span>
      </p>
    </div>
  );

  const credit = (
    <div className="rounded-xl border border-border-soft bg-surface-subtle p-3">
      <div className="flex items-center justify-between gap-2 text-micro">
        <span className="truncate font-medium text-mainBlack">
          Ngozi Fabrics Onitsha
        </span>
        <span className="shrink-0 rounded-full bg-status-low-bg px-2 py-0.5 font-medium text-status-low">
          Part-paid
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border-soft">
        <div className="h-full w-1/2 rounded-full bg-status-low" />
      </div>
      <div className="mt-1.5 flex justify-between text-micro text-softGray">
        <span>₦150,000 paid · verified</span>
        <span className="font-medium text-mainBlack">₦155,000 left</span>
      </div>
    </div>
  );

  const stockWatch = (
    <div className="rounded-xl border border-border-soft bg-surface-subtle p-3">
      <div className="flex items-center justify-between text-micro">
        <span className="font-medium text-mainBlack">Stock watch</span>
        <span className="text-softGray">All stock</span>
      </div>
      {[
        { name: "Super Wax Ankara", note: "2 days left", tone: "text-status-out" },
        { name: "Hollandis Wax", note: "4 days left", tone: "text-status-low" },
      ].map((row) => (
        <div
          key={row.name}
          className="mt-2 flex items-center justify-between border-t border-border-soft pt-2 text-micro"
        >
          <span className="truncate text-mainBlack">{row.name}</span>
          <span className={row.tone}>{row.note}</span>
        </div>
      ))}
    </div>
  );

  const locations = (
    <div className="rounded-xl border border-border-soft bg-surface-subtle p-3 text-micro">
      {[
        ["Balogun Stall 3", "15 bundles"],
        ["Maza Maza Warehouse", "64 yards"],
        ["Ariaria Shop", "8 cartons"],
      ].map(([place, count]) => (
        <div
          key={place}
          className="flex items-center justify-between gap-2 py-0.5"
        >
          <span className="flex min-w-0 items-center gap-1.5 text-mainBlack">
            <MapPin className="size-3 shrink-0 text-softGray" />
            <span className="truncate">{place}</span>
          </span>
          <span className="shrink-0 text-softGray">{count}</span>
        </div>
      ))}
      <p className="mt-2 rounded-lg bg-surface-warm px-2 py-1.5 text-warm-ink">
        60 bundles on the way to Stall 3
      </p>
    </div>
  );

  const offline = (
    <div className="rounded-xl border border-dashed border-border-soft bg-surface-subtle p-3">
      <div className="flex items-center gap-1.5 text-micro font-medium text-mainBlack">
        <WifiOff className="size-3.5 text-status-low" />
        Offline
      </div>
      <p className="mt-1.5 text-micro text-softGray">
        3 sales saved on this phone
      </p>
      <p className="text-micro text-softGray">
        Syncs when you&rsquo;re back online
      </p>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-border-soft">
        <div className="h-full w-1/3 rounded-full bg-mainGreen" />
      </div>
    </div>
  );

  const features = [
    {
      title: "Invoices on WhatsApp",
      body: "A clear bill and a payment link in one tap. Your customer needs no app and no account.",
      vignette: whatsapp,
    },
    {
      title: "Wholesale prices, set once",
      body: "Retail, semi-wholesale and bulk prices apply themselves, and quantity breaks do too.",
      vignette: prices,
    },
    {
      title: "Credit and part payments",
      body: "Track who owes what. Customers can pay in parts on the same link, and every part is confirmed.",
      vignette: credit,
    },
    {
      title: "Warnings before you run out",
      body: "Ownashop watches what sells fast and tells you while there is still time to restock.",
      vignette: stockWatch,
    },
    {
      title: "Stock across every location",
      body: "Stall, shop and warehouse in one view, with transfers that leave one count and arrive in another.",
      vignette: locations,
    },
    {
      title: "Works offline",
      body: "Record sales without data. They sync when the network comes back.",
      vignette: offline,
    },
  ];

  return (
    <section id="features" className="scroll-mt-20 border-b border-border-soft">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="font-heading text-heading font-semibold tracking-tight text-mainBlack lg:text-display">
            Everything a wholesale shop needs. Nothing it doesn&rsquo;t.
          </h2>
          <p className="mt-3 text-body-lg text-softGray">
            Built for busy markets and customers who prefer transfer.
          </p>
        </Reveal>
        <motion.div
          {...containerProps}
          className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {features.map((feature) => (
            <FeatureCard
              key={feature.title}
              title={feature.title}
              vignette={feature.vignette}
              itemProps={itemProps}
            >
              {feature.body}
            </FeatureCard>
          ))}
        </motion.div>
      </div>
    </section>
  );
}

function NumbersBand() {
  const { containerProps, itemProps } = useReveal();
  const numbers = [
    {
      value: "1",
      label: "account number for every invoice, so a payment matches the bill it paid",
    },
    { value: "7", label: "days free to try everything, with no card" },
    { value: "0", label: "screenshots needed to confirm a payment" },
    { value: "1", label: "price for every feature - no add-ons" },
  ];

  return (
    <section className="border-b border-border-soft bg-brand-forest text-white">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <motion.div
          {...containerProps}
          className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4"
        >
          {numbers.map((number) => (
            <motion.div {...itemProps} key={number.value + number.label}>
              <p className="font-heading text-display-lg font-semibold tabular-nums">
                {number.value}
              </p>
              <p className="mt-2 max-w-52 text-body leading-6 text-white/75">
                {number.label}
              </p>
            </motion.div>
          ))}
        </motion.div>
      </div>
    </section>
  );
}

function LocationsSection() {
  return (
    <section className="border-b border-border-soft">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <Reveal className="flex flex-col gap-6 rounded-2xl border border-border-soft bg-surface-warm p-6 sm:p-10 lg:flex-row lg:items-center lg:justify-between lg:gap-10">
          <div className="max-w-xl">
            <h2 className="font-heading text-heading font-semibold tracking-tight text-warm-ink lg:text-display">
              One shop or five markets. Same ledger.
            </h2>
            <p className="mt-3 text-body-lg leading-7 text-warm-ink">
              Sell in Lagos, keep stock in Aba, send goods to Kano. Every
              location, transfer and payment lives in one place - and each
              trader only ever sees their own.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              "Balogun Stall 3",
              "Maza Maza Warehouse",
              "Ariaria Shop",
              "Kano Depot",
            ].map((place) => (
              <span
                key={place}
                className="rounded-full border border-warm-ink/20 bg-card/60 px-3 py-1.5 text-caption font-medium text-warm-ink"
              >
                {place}
              </span>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function PricingSection() {
  const { data, isPending, isError } = useSubscriptionPlans();
  const plans = data?.body ?? [];
  const { containerProps, itemProps } = useReveal();

  return (
    <section id="pricing" className="scroll-mt-20 border-b border-border-soft">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="font-heading text-heading font-semibold tracking-tight text-mainBlack lg:text-display">
            One price. Every feature.
          </h2>
          <p className="mt-3 text-body-lg text-softGray">
            Start with 7 days free. No card needed - pick a plan when
            you&rsquo;re ready.
          </p>
        </Reveal>

        <motion.div
          {...containerProps}
          className="mx-auto mt-8 grid max-w-4xl gap-4 md:grid-cols-3"
        >
          {isPending &&
            [0, 1, 2].map((index) => (
              <div
                key={index}
                className="rounded-2xl border border-border-soft bg-card p-5"
              >
                <Skeleton className="h-4 w-20" />
                <Skeleton className="mt-4 h-9 w-32" />
                <Skeleton className="mt-2 h-3 w-24" />
                <Skeleton className="mt-6 h-11 w-full rounded-full" />
              </div>
            ))}

          {isError && (
            <div className="rounded-2xl border border-border-soft bg-card p-6 text-center md:col-span-3">
              <p className="text-body text-softGray">
                Live pricing could not load right now. You will see the plans
                when you create your account.
              </p>
              <ButtonLink
                to="/auth/register"
                className="mt-4 min-h-11 rounded-full bg-mainGreen px-6 text-white hover:bg-mainGreen/90"
              >
                Start free
              </ButtonLink>
            </div>
          )}

          {plans.map((plan) => (
            <motion.div
              {...itemProps}
              key={plan.id}
              className="flex flex-col rounded-2xl border border-border-soft bg-card p-5"
            >
              <p className="text-body font-medium text-softGray">
                {plan.name}
              </p>
              <p className="mt-2 font-heading text-display font-semibold tabular-nums text-mainBlack">
                {formatNaira(plan.amount)}
              </p>
              <p className="mt-1 text-caption text-softGray">
                {plan.billingPeriod}
              </p>
              {plan.savings && (
                <p className="mt-2 w-fit rounded-full bg-status-healthy-bg px-2.5 py-1 text-micro font-medium text-status-healthy">
                  {plan.savings}
                </p>
              )}
              <div className="mt-auto pt-5">
                <ButtonLink
                  to="/auth/register"
                  onClick={() => trackCta("pricing", plan.id)}
                  className="min-h-11 w-full rounded-full border border-border-soft bg-card font-medium text-mainBlack hover:bg-surface-subtle"
                >
                  Start free
                </ButtonLink>
              </div>
            </motion.div>
          ))}
        </motion.div>

        <p className="mt-5 text-center text-micro text-softGray">
          Prices in naira. Cancel any time and keep access to the end of the
          period you paid for.
        </p>
      </div>
    </section>
  );
}

function FaqSection() {
  // Short, honest answers to the objections a trader has before signing up.
  // Nothing here promises a feature the product does not have.
  const faqs = [
    {
      q: "Do my customers need an account or an app?",
      a: "No. They get a link, open it in their browser, see the bill and pay. No sign-up, no download.",
    },
    {
      q: "How does Ownashop know a payment is real?",
      a: "Each invoice gets its own account number. When the money lands, Paystack tells Ownashop directly, so the bill is marked paid without anyone checking a screenshot.",
    },
    {
      q: "What happens when the network is bad?",
      a: "You can record sales offline. They are saved on the device and sync when the connection comes back.",
    },
    {
      q: "How much does it cost?",
      a: "7 days free, then one plan for the whole business: monthly, every 6 months, or yearly. Every feature is on every plan, and the trial needs no card.",
    },
    {
      q: "Who holds my customers' money?",
      a: "You do. Card and transfer payments settle into your own Paystack settlement account. Ownashop never receives or holds your customers' money, and takes no share of your sales.",
    },
    {
      q: "Can I manage more than one shop?",
      a: "Yes. Add each location - stall, shop, warehouse - and move stock between them with transfers that leave one count and arrive in another.",
    },
    {
      q: "What happens to my data if I leave?",
      a: "You can export everything from Settings, and deleting your account removes your business, customer, invoice and payment records.",
    },
  ];

  return (
    <section id="faq" className="scroll-mt-20 border-b border-border-soft">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="font-heading text-heading font-semibold tracking-tight text-mainBlack lg:text-display">
            Questions traders ask.
          </h2>
          <p className="mt-3 text-body-lg text-softGray">
            If yours is not here, email support@ownashop.com.
          </p>
        </Reveal>

        <Reveal className="mx-auto mt-8 max-w-3xl divide-y divide-border-soft rounded-2xl border border-border-soft bg-card">
          {faqs.map((faq) => (
            <details key={faq.q} className="group px-5 py-4">
              <summary
                className={cn(
                  "flex cursor-pointer list-none items-center justify-between gap-4 rounded text-body-lg font-medium text-mainBlack [&::-webkit-details-marker]:hidden",
                  focusRing,
                )}
              >
                {faq.q}
                <Plus className="size-4 shrink-0 text-softGray transition-transform group-open:rotate-45" />
              </summary>
              <p className="mt-2 max-w-prose text-body leading-6 text-softGray">
                {faq.a}
              </p>
            </details>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

function ClosingCta() {
  return (
    <section id="closing-cta" className="bg-surface-subtle">
      <Reveal className="mx-auto w-full max-w-6xl px-4 py-16 text-center sm:px-6">
        <BadgeCheck className="mx-auto size-8 text-mainGreen" />
        <h2 className="mx-auto mt-4 max-w-xl font-heading text-heading font-semibold tracking-tight text-mainBlack sm:text-display">
          Put your market day in order.
        </h2>
        <p className="mx-auto mt-3 max-w-md text-body-lg text-softGray">
          Bills your customers can pay without an account, and stock you can
          trust across every shop you own.
        </p>
        <ButtonLink
          to="/auth/register"
          onClick={() => trackCta("closing")}
          className="mt-6 min-h-11 rounded-full bg-mainGreen px-6 text-white hover:bg-mainGreen/90"
        >
          Create your free account
          <ArrowRight className="size-4" />
        </ButtonLink>
        <p className="mt-3 text-micro text-softGray">
          <Check className="mr-1 inline size-3" />
          7 days free · no card · cancel any time
        </p>
      </Reveal>
    </section>
  );
}

function SiteFooter() {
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
      ],
    },
  ];

  return (
    <footer className="border-t border-border-soft bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-[1.5fr_repeat(3,1fr)]">
          <div>
            <Link to="/" className="flex items-center gap-2">
              <img src="/logo-green.svg" alt="" className="h-7 w-auto" />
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
                {column.links.map((link) =>
                  link.href.startsWith("#") ? (
                    <li key={link.label}>
                      <a
                        href={link.href}
                        className={cn(
                          "rounded text-body text-softGray transition-colors hover:text-mainBlack",
                          focusRing,
                        )}
                      >
                        {link.label}
                      </a>
                    </li>
                  ) : (
                    <li key={link.label}>
                      <Link
                        to={link.href}
                        className={cn(
                          "rounded text-body text-softGray transition-colors hover:text-mainBlack",
                          focusRing,
                        )}
                      >
                        {link.label}
                      </Link>
                    </li>
                  ),
                )}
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

/**
 * A bottom bar on phones only, so the sign-up action stays reachable while the
 * visitor is deep in the page. It appears after the hero and hides once the
 * closing CTA is on screen, so it never covers the real one. The cookie banner
 * sits above it (z-50 vs z-40) until dismissed.
 */
function MobileCta() {
  const reduce = useReducedMotion();
  const [show, setShow] = useState(false);

  useEffect(() => {
    let pastHero = false;
    let atClosing = false;
    const update = () => setShow(pastHero && !atClosing);

    const closing = document.querySelector("#closing-cta");
    const observer = closing
      ? new IntersectionObserver(
          ([entry]) => {
            atClosing = entry.isIntersecting;
            update();
          },
          { rootMargin: "0px 0px -30% 0px" },
        )
      : null;
    if (closing) observer?.observe(closing);

    const onScroll = () => {
      pastHero = window.scrollY > 480;
      update();
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, []);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={reduce ? false : { y: 80 }}
          animate={{ y: 0 }}
          exit={reduce ? { opacity: 0 } : { y: 80 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border-soft bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:hidden"
        >
          <ButtonLink
            to="/auth/register"
            onClick={() => trackCta("sticky")}
            className="min-h-11 w-full rounded-full bg-mainGreen px-6 text-white hover:bg-mainGreen/90"
          >
            Start free for 7 days
            <ArrowRight className="size-4" />
          </ButtonLink>
          <p className="mt-1.5 text-center text-micro text-softGray">
            7 days free · no card needed
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default function Home() {
  // Smooth anchor scrolling for this page only. Applied to <html> because that
  // is the scroll container; removed on unmount so dashboard route changes stay
  // instant. The global reduced-motion rule in index.css overrides it.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("scroll-smooth");
    return () => root.classList.remove("scroll-smooth");
  }, []);

  return (
    <div className="min-h-svh bg-background">
      <SiteNav />
      <main>
        <Hero />
        <MarketSection />
        <FeatureGrid />
        <NumbersBand />
        <LocationsSection />
        <PricingSection />
        <FaqSection />
        <ClosingCta />
      </main>
      <SiteFooter />
      <MobileCta />
    </div>
  );
}
