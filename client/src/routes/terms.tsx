import { Link } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { PRIVACY_EMAIL, SUPPORT_EMAIL } from "@/lib/constants";
import {
  LEGAL_ENTITY,
  LEGAL_LAST_UPDATED,
  isLegalEntityRegistered,
  legalEntityLabel,
} from "@/lib/legal";

/**
 * Plain-language Terms of Use.
 *
 * Copy source: `tasks/legal-drafts.md`. The wording deliberately names the trader
 * as the seller and Ownashop as the software, because that is the legal position
 * in `tasks/legal-brief.md` - it is not marketing language and should not be
 * softened.
 */
type Clause = {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  after?: string[];
};

const clauses = (): Clause[] => [
  {
    heading: "1. Who we are",
    paragraphs: [
      isLegalEntityRegistered()
        ? `${legalEntityLabel()} ("Ownashop", "we", "us") operates this service. We are a private limited liability company incorporated in Nigeria, with our registered office at ${LEGAL_ENTITY.address}.`
        : `This service is operated under the name Ownashop ("Ownashop", "we", "us"), from ${LEGAL_ENTITY.address}. Our company registration is in progress.`,
      `You can reach us at ${SUPPORT_EMAIL}. For anything about your data, use ${PRIVACY_EMAIL}.`,
      "These Terms are the agreement between you and Ownashop. By creating an account, or by continuing to use Ownashop after we change these Terms, you accept them.",
    ],
  },
  {
    heading: "2. What Ownashop is - and what it is not",
    paragraphs: [
      "Ownashop gives you tools to run your business: stock across locations, products, customers, invoices, payment collection, and reports. It is software.",
    ],
    bullets: [
      "**You are the seller.** Your customer's contract is with you, not with Ownashop.",
      "**You** set the price, describe the goods, deliver them, and honour any warranty, return or refund.",
      "**We** provide the tools you use to keep records, issue the bill, and offer your customer a way to pay.",
    ],
    after: [
      "We are not a shop, a marketplace, or your agent, and we do not take a share of your sales. We earn from your subscription.",
    ],
  },
  {
    heading: "3. Your account",
    bullets: [
      "Give accurate details and keep them current, and verify your email address. Some features stay locked until you do.",
      "Keep your password safe. You are responsible for activity under your account and by your team. Team roles (owner, manager, staff) are enforced by the service.",
      "One business per account. Do not create accounts to evade a suspension or a restriction.",
      "You must be at least 18 to use Ownashop.",
    ],
  },
  {
    heading: "4. Your records and your customers",
    bullets: [
      "**Your business records are yours.** Products, prices, stock, customers, invoices and payments stay yours. We do not sell them, and we do not contact your customers or market to them.",
      "**You control your customers' data.** When you enter a customer's name, phone number, email, notes or credit, you decide what to collect, and you are responsible for having a lawful basis to collect it and for telling your customers that you keep it.",
      "**We store it for you and follow your instructions.** We do not use your customer records for our own purposes. See the Privacy Policy.",
      "You can export your data at any time from Settings \u2192 Account \u2192 Download my data.",
      "Do not enter card numbers, passwords, or other people's financial secrets into free-text fields. We never need them.",
    ],
  },
  {
    heading: "5. Acceptable use",
    paragraphs: ["You agree not to use Ownashop to:"],
    bullets: [
      "break any Nigerian law, or the law that applies where you operate;",
      "issue an invoice for goods or services you do not intend to supply;",
      "impersonate another business, or misrepresent what you sell;",
      "attempt to access another business's records, bypass access controls, scrape the service, or interfere with it;",
      "send unsolicited bulk messages through bill links or contact features;",
      "store or transmit malicious code.",
    ],
  },
  {
    heading: "5a. Goods you may not sell",
    paragraphs: ["You may not list, invoice or sell any of the following:"],
    bullets: [
      "narcotic or psychotropic drugs, including cannabis, cocaine, heroin, LSD, tramadol and similar controlled substances;",
      "prescription-only medicines, or drugs, food, cosmetics, medical devices or packaged water that are not registered with NAFDAC;",
      "**tobacco or nicotine products, including vapes** - Nigerian law bans selling these online (National Tobacco Control Act 2015, s.13(4));",
      "firearms, ammunition, air pistols, replica weapons, or explosives;",
      "counterfeit or pirated goods, or counterfeit currency;",
      "obscene or pornographic material;",
      "human parts or organs, or anything connected to human trafficking;",
      "endangered species or wildlife products;",
      "stolen goods, cloned cards, bank or wallet accounts, or anything that facilitates money laundering;",
      "forged certificates, diplomas, or government documents;",
      "unlicensed gambling, betting or lotteries;",
      "cryptocurrency, or any Ponzi, pyramid or get-rich-quick scheme.",
    ],
    after: [
      "**Allowed with conditions:** alcohol (you must state 18+); NAFDAC-registered products (show the NAFDAC number); refurbished or second-hand goods (state the condition).",
      "If you sell something on the prohibited list, we may pause your online payments while we look into it, and we may end your access for a serious or repeated breach. See clause 10.",
    ],
  },
  {
    heading: "6. Getting paid by your customers",
    bullets: [
      "Card and Paystack transfer payments settle **directly into your own Paystack settlement account**. Ownashop does not receive, hold, or control your customers' money, and cannot move it out of your account.",
      "To collect online you must connect a settlement account through Paystack. If you do not, you can still show your bank details on the bill and confirm transfers yourself.",
      "**Bank transfers you confirm yourself are your responsibility.** Record them only after the money is in your account.",
      "You are responsible for the accuracy of the bank details you publish.",
      "Paystack's own terms also apply to the payment part of the service.",
    ],
  },
  {
    heading: "7. Refunds and chargebacks on your sales",
    bullets: [
      "**A refund is your decision and your money.** If you refund a customer, record it on the payment so your books stay right. We do not move the money for you and we do not refund your customer on your behalf.",
      "**A chargeback is your bank dispute.** Your customer's bank reverses the payment from your settlement account, and Paystack applies its dispute fee there. Ownashop does not absorb that fee and does not pass it to your customer.",
      "When a chargeback is raised we tell you and give you the deadline. When one is lost, we mark the payment as reversed and reopen the invoice balance, so your records match your bank.",
      "Repeated lost chargebacks can lead to your online payments being paused. See clause 10.",
    ],
  },
  {
    heading: "8. Plans, billing and renewal",
    bullets: [
      "A new business gets **one 7-day free trial**. No card is required to start, and nothing is charged until you choose and pay for a plan.",
      "Plans are **\u20a65,000 every month**, **\u20a627,000 every 6 months**, or **\u20a648,000 every year**, as shown at checkout. Prices are in naira.",
      "**Paid plans renew automatically** at the end of each period until you cancel.",
      "Cancel any time from **Settings \u2192 Billing \u2192 Cancel subscription**. Cancelling stops the next renewal; you keep access until the end of the period you already paid for.",
      "If a renewal payment fails, we will try it again and tell you. While a payment is outstanding you can still see your records, but you may not be able to add or change anything until it is settled.",
      "We may change plan prices. We will give you at least **30 days'** notice by email and in the dashboard before a change applies to you, and a change never applies to a period you have already paid for.",
      "Payments are processed by Paystack. We do not store card details.",
    ],
  },
  {
    heading: "9. Refunds on your subscription",
    paragraphs: [
      "We will refund you in full if any of these happens:",
    ],
    bullets: [
      "you were charged **twice** for the same period;",
      "you were charged **after you cancelled**, or after we told you your subscription had ended;",
      "the service was **unavailable to you for 7 days or more** in a paid month, and you tell us within 30 days of the outage;",
      "you bought a **yearly plan by mistake** and tell us within **14 days**, and you have not used the account materially since paying.",
    ],
    after: [
      "Every other request is considered case by case. Email " +
        SUPPORT_EMAIL +
        " with your business name and the Paystack reference from your receipt.",
      "Approved refunds go back to the card or account that paid, through Paystack, usually within 5-10 business days.",
    ],
  },
  {
    heading: "10. When we pause online payments",
    bullets: [
      "We may pause **online payments** on your account if **two chargebacks on your sales are lost within a rolling 90 days**.",
      "We may also pause online payments **while we look into a report that you are selling a prohibited item** (clause 5a), or if we are required to by Paystack, a bank, a regulator or a court, or if we reasonably believe the account is being used for fraud.",
      "A pause does **not** delete anything, does not close your account, and does not stop you selling. **Bank transfer keeps working**, so your customers can still pay you, and your records stay available.",
      "We tell you when a pause happens and why. To have it reviewed, email " +
        SUPPORT_EMAIL +
        ".",
    ],
  },
  {
    heading: "11. Ending the agreement",
    bullets: [
      "**You** can delete your account at any time from **Settings \u2192 Account \u2192 Delete account** using your password and the word DELETE. An owner must remove other team members first. Deletion removes your business records and cannot be undone.",
      "**We** may suspend or end your access for a serious breach of these Terms, for non-payment, for fraud, or where the law requires it. Where it is reasonable and lawful to do so, we will tell you first and give you a chance to fix the problem.",
      "If we end your access without cause, we will refund the unused part of any period you have already paid for.",
    ],
  },
  {
    heading: "12. Availability and changes to the service",
    bullets: [
      "We work to keep Ownashop running, but we do not promise it will never be interrupted. Maintenance, provider outages and events outside our control can interrupt it.",
      "We may add, change or remove features. We will not materially reduce what you paid for during a paid period without telling you.",
      "**Keep your own records too.** Export what you need for your own bookkeeping and tax obligations. Ownashop is a record-keeping tool, not your statutory books.",
    ],
  },
  {
    heading: "13. Our responsibility",
    bullets: [
      "We provide Ownashop with reasonable skill and care. We do not promise that it will be error-free or uninterrupted.",
      "We are not responsible for the goods or services you sell, for your customers' claims about them, or for decisions Paystack, a bank, or a customer's bank makes about a payment.",
      "We are not liable for indirect or consequential loss, or for lost profit, revenue, goodwill or data.",
      "Our total liability to you in any 12-month period is limited to the subscription fees you paid us in that period.",
      "Nothing in these Terms limits liability that cannot be limited by Nigerian law.",
    ],
  },
  {
    heading: "14. Governing law and disputes",
    bullets: [
      `These Terms are governed by the laws of the ${LEGAL_ENTITY.governingLaw}.`,
      `If you have a problem, email ${SUPPORT_EMAIL} first. We will try in good faith to resolve it within **30 days**.`,
      `If it is not resolved, the courts of **${LEGAL_ENTITY.courts}** have exclusive jurisdiction, and you and we both submit to them.`,
    ],
  },
  {
    heading: "15. Changes to these Terms",
    paragraphs: [
      "We may update these Terms. For a material change we will notify you by email or in the dashboard at least **30 days** before it takes effect, and the current version will always be at /terms with the date it changed. If you do not agree, you may stop using Ownashop and delete your account before the change applies.",
    ],
  },
  {
    heading: "16. Contact and notices",
    paragraphs: [
      `Ownashop, ${LEGAL_ENTITY.address}. ${SUPPORT_EMAIL} for support, ${PRIVACY_EMAIL} for data requests.`,
      "Notices to you go to the email address on your account. Notices to us must go to the addresses above.",
    ],
  },
];

/**
 * Renders `**bold**` spans without pulling in a markdown renderer, so the copy
 * above stays readable in source.
 */
const RichText = ({ text }: { text: string }) => {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, index) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <strong className="font-semibold text-mainBlack" key={index}>
            {part.slice(2, -2)}
          </strong>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
};

export default function Terms() {
  const registered = isLegalEntityRegistered();

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-12">
      <p className="text-sm font-medium text-softGray">
        {LEGAL_ENTITY.tradingName}
      </p>
      <h1 className="mt-1 text-2xl font-semibold text-mainBlack lg:text-3xl">
        Terms of Use
      </h1>
      <p className="mt-2 text-sm leading-6 text-softGray">
        Last updated {LEGAL_LAST_UPDATED}. These Terms are written in plain
        language on purpose; where they differ from the law, the law wins.
      </p>

      {!registered && (
        <Alert className="mt-6 border-warm-ink/20 bg-surface-warm text-warm-ink">
          <AlertTitle>Draft - not yet in force</AlertTitle>
          <AlertDescription className="text-warm-ink/80">
            Our company registration is in progress, so these Terms are not yet
            binding and they must not be relied on. They are published here so the
            wording is open to review. Existing accounts remain governed by the
            plain-language policies already in place.
          </AlertDescription>
        </Alert>
      )}

      <div className="mt-10 space-y-8">
        {clauses().map((clause) => (
          <section key={clause.heading} className="space-y-3">
            <h2 className="text-lg font-semibold text-mainBlack">
              {clause.heading}
            </h2>
            {clause.paragraphs?.map((paragraph) => (
              <p
                className="text-sm leading-6 text-softGray"
                key={paragraph.slice(0, 40)}
              >
                <RichText text={paragraph} />
              </p>
            ))}
            {clause.bullets && (
              <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-softGray">
                {clause.bullets.map((bullet) => (
                  <li key={bullet.slice(0, 40)}>
                    <RichText text={bullet} />
                  </li>
                ))}
              </ul>
            )}
            {clause.after?.map((paragraph) => (
              <p
                className="text-sm leading-6 text-softGray"
                key={paragraph.slice(0, 40)}
              >
                <RichText text={paragraph} />
              </p>
            ))}
          </section>
        ))}
      </div>

      <div className="mt-10 flex flex-wrap gap-3 border-t border-border-soft pt-6">
        <Link className="text-sm font-medium text-mainGreen underline" to="/privacy">
          Privacy and data retention
        </Link>
        <Link className="text-sm font-medium text-mainGreen underline" to="/cookies">
          Cookie policy
        </Link>
      </div>
    </div>
  );
}
