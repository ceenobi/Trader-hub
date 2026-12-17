import { motion, type MotionProps } from "framer-motion";
import {
  ArrowRight,
  MapPin,
  MessageCircle,
  Plus,
  WifiOff,
} from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { Skeleton } from "@/components/ui/skeleton";
import { useSubscriptionPlans } from "@/features/subscriptions/api";
import { focusRing, trackCta } from "@/lib/marketing";
import { cn, formatNaira } from "@/lib/utils";
import { DashboardPreview } from "./dashboard-preview";
import { MarketStrip } from "@/components/marketing/market-strip";
import { MarketingCta } from "@/components/marketing/marketing-cta";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { Reveal } from "@/components/marketing/reveal";
import { useReveal } from "@/components/marketing/use-reveal";

/**
 * The public marketing page, served at `/`.
 *
 * Structure follows the Figma home page (hero -> dashboard proof -> market
 * language -> features -> numbers -> pricing -> footer), rebuilt with
 * Ownashop's own design tokens and honest copy. Nothing here claims customers,
 * testimonials or numbers the product cannot show.
 */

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
                className="min-h-11 w-full rounded-full bg-primary px-6 text-primary-foreground hover:bg-primary/90 sm:w-auto"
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

        <div className="mt-8">
          <MarketStrip />
        </div>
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
                ? "bg-primary font-medium text-primary-foreground"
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
        <div className="h-full w-1/3 rounded-full bg-primary" />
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
                className="mt-4 min-h-11 rounded-full bg-primary px-6 text-primary-foreground hover:bg-primary/90"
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

export default function Home() {
  return (
    <MarketingShell>
      <Hero />
      <MarketSection />
      <FeatureGrid />
      <NumbersBand />
      <LocationsSection />
      <PricingSection />
      <FaqSection />
      <MarketingCta />
    </MarketingShell>
  );
}
