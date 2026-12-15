import { BadgeCheck, Banknote, ShieldCheck, WifiOff } from "lucide-react";
import { MarketStrip } from "@/components/marketing/market-strip";
import { MarketingCta } from "@/components/marketing/marketing-cta";
import { MarketingSection } from "@/components/marketing/marketing-section";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { Reveal } from "@/components/marketing/reveal";

/**
 * About: why Ownashop exists and what it will not do.
 *
 * Nothing here invents a founding story, a team or numbers. It states the
 * product's position, which is also the legal position in the Terms.
 */

const principles = [
  {
    icon: ShieldCheck,
    title: "You are the seller.",
    body: "Ownashop is the software. Your customer's contract is with you - you set the price, deliver the goods and settle any return. We never take over your sale or stand between you and your buyer.",
  },
  {
    icon: Banknote,
    title: "Your money stays yours.",
    body: "Card and transfer payments settle into your own Paystack settlement account. Ownashop does not hold your customers' money and takes no share of what you sell.",
  },
  {
    icon: BadgeCheck,
    title: "Proof, not screenshots.",
    body: "Every invoice gets its own account number, and the payment provider confirms the money directly. A fake alert cannot mark a bill as paid.",
  },
  {
    icon: WifiOff,
    title: "It works when the network doesn't.",
    body: "Crowded markets have weak data. You can record sales offline, and they sync when the connection comes back.",
  },
];

export default function About() {
  return (
    <MarketingShell>
      <MarketingSection className="bg-surface-subtle">
        <Reveal className="mx-auto max-w-3xl text-center">
          <p className="mx-auto w-fit rounded-full border border-border-soft bg-card px-3 py-1 text-micro font-medium text-softGray">
            About Ownashop
          </p>
          <h1 className="mt-5 font-heading text-display font-semibold leading-[1.08] tracking-tight text-mainBlack sm:text-display-lg">
            Software for the way Nigeria actually trades.
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-body-lg text-softGray">
            Ownashop is a business tool for wholesale traders - stock across
            locations, bills your customers can pay without an account, and a
            clean record of who owes what.
          </p>
        </Reveal>
      </MarketingSection>

      <MarketingSection width="narrow">
        <Reveal>
          <h2 className="font-heading text-heading font-semibold tracking-tight text-mainBlack">
            Why it exists.
          </h2>
          <div className="mt-4 space-y-4 text-body-lg leading-7 text-softGray">
            <p>
              Most inventory and payment software is built for a shop with fast
              internet, fixed prices and customers who pay by card. A trader in
              Balogun, Alaba or Ariaria works differently: the network drops,
              deals happen on WhatsApp, the price depends on who is buying and
              how much, regulars take goods on credit, and a screenshot is not
              proof that money arrived.
            </p>
            <p>
              Ownashop is built around those realities instead of asking the
              market to change. Your customers need no account or app - they get
              a link and pay. Prices for retail, semi-wholesale and bulk buyers
              apply themselves. Stock is counted per location, so what is in the
              warehouse is not confused with what is on the stall.
            </p>
            <p>
              We are a software company, not a marketplace: we earn from the
              subscription, not from your sales.
            </p>
          </div>
        </Reveal>
      </MarketingSection>

      <MarketingSection>
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="font-heading text-heading font-semibold tracking-tight text-mainBlack lg:text-display">
            What we will not compromise on.
          </h2>
        </Reveal>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {principles.map((principle) => (
            <Reveal
              key={principle.title}
              className="rounded-2xl border border-border-soft bg-card p-5"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-brand-soft text-mainGreen">
                <principle.icon className="size-4" />
              </span>
              <h3 className="mt-3 font-heading text-title font-semibold text-mainBlack">
                {principle.title}
              </h3>
              <p className="mt-1.5 text-body leading-6 text-softGray">
                {principle.body}
              </p>
            </Reveal>
          ))}
        </div>
      </MarketingSection>

      <MarketingSection>
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="font-heading text-heading font-semibold tracking-tight text-mainBlack lg:text-display">
            The markets that shaped it.
          </h2>
          <p className="mt-3 text-body-lg text-softGray">
            Wholesale markets across Nigeria, where the same few problems come
            up every day.
          </p>
        </Reveal>
        <div className="mt-8">
          <MarketStrip />
        </div>
      </MarketingSection>

      <MarketingCta />
    </MarketingShell>
  );
}
