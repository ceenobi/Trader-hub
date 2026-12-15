import {
  Building2,
  Mail,
  Phone,
  ShieldCheck,
} from "lucide-react";
import { MarketingCta } from "@/components/marketing/marketing-cta";
import { MarketingSection } from "@/components/marketing/marketing-section";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { Reveal } from "@/components/marketing/reveal";
import {
  PRIVACY_EMAIL,
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
} from "@/lib/constants";

/**
 * Contact: the real ways to reach Ownashop, and who to ask first.
 *
 * There is deliberately no contact form - the API has no endpoint for one, and
 * a form that silently fails is worse than an email address.
 */

const channels = [
  {
    icon: Mail,
    title: "Support",
    value: SUPPORT_EMAIL,
    href: `mailto:${SUPPORT_EMAIL}`,
    body: "Billing, plans, how-to questions, anything about your account.",
  },
  {
    icon: ShieldCheck,
    title: "Privacy and data requests",
    value: PRIVACY_EMAIL,
    href: `mailto:${PRIVACY_EMAIL}`,
    body: "A copy of your data, a correction, or deletion. We aim to answer within 30 days.",
  },
  {
    icon: Phone,
    title: "Phone",
    value: SUPPORT_PHONE,
    href: `tel:${SUPPORT_PHONE.replace(/\s/g, "")}`,
    body: "Call if you would rather speak to someone.",
  },
  {
    icon: Building2,
    title: "Office",
    value: "1 Awoyokun Street, Onipanu, Lagos, Nigeria",
    body: "For post and formal notices.",
  },
];

export default function Contact() {
  return (
    <MarketingShell>
      <MarketingSection className="bg-surface-subtle">
        <Reveal className="mx-auto max-w-3xl text-center">
          <p className="mx-auto w-fit rounded-full border border-border-soft bg-card px-3 py-1 text-micro font-medium text-softGray">
            Contact
          </p>
          <h1 className="mt-5 font-heading text-display font-semibold leading-[1.08] tracking-tight text-mainBlack sm:text-display-lg">
            Talk to us.
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-body-lg text-softGray">
            A real person reads every message. Pick the address that fits, and
            include your business name so we can find your account.
          </p>
        </Reveal>
      </MarketingSection>

      <MarketingSection>
        <div className="grid gap-4 sm:grid-cols-2">
          {channels.map((channel) => (
            <Reveal
              key={channel.title}
              className="rounded-2xl border border-border-soft bg-card p-5"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-brand-soft text-mainGreen">
                <channel.icon className="size-4" />
              </span>
              <h2 className="mt-3 font-heading text-title font-semibold text-mainBlack">
                {channel.title}
              </h2>
              {channel.href ? (
                <a
                  href={channel.href}
                  className="mt-1 block break-words text-body-lg font-medium text-mainGreen underline-offset-2 hover:underline"
                >
                  {channel.value}
                </a>
              ) : (
                <p className="mt-1 text-body-lg font-medium text-mainBlack">
                  {channel.value}
                </p>
              )}
              <p className="mt-2 text-body leading-6 text-softGray">
                {channel.body}
              </p>
            </Reveal>
          ))}
        </div>
      </MarketingSection>

      <MarketingSection width="narrow">
        <Reveal className="rounded-2xl border border-border-soft bg-surface-warm p-6">
          <h2 className="font-heading text-title font-semibold text-warm-ink">
            Asking about a bill or a payment?
          </h2>
          <p className="mt-2 text-body leading-6 text-warm-ink">
            Contact the business that sent it to you first. Each trader owns
            their records, and Ownashop cannot change or release them without
            that trader's instruction. If you are the trader, have your invoice
            number and the Paystack reference ready and we can look faster.
          </p>
        </Reveal>
      </MarketingSection>

      <MarketingCta
        title="Start with 7 days free."
        body="Every feature on every plan, no card needed. You can reach us any time."
      />
    </MarketingShell>
  );
}
