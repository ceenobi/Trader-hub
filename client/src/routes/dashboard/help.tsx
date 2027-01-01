import { useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  ChevronDown,
  CreditCard,
  FileText,
  Lightbulb,
  Mail,
  Phone,
  Rocket,
  Search,
  ShieldCheck,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router";
import { Input } from "@/components/ui/input";
import { SUPPORT_EMAIL, SUPPORT_PHONE } from "@/lib/constants";

type HelpLink = { label: string; to: string };

type HelpQuestion = {
  question: string;
  answer: ReactNode;
  links?: HelpLink[];
};

type HelpTopic = {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  questions: HelpQuestion[];
};

const topics: HelpTopic[] = [
  {
    id: "getting-started",
    title: "Getting started",
    description: "Set up your shop, add stock, send a first invoice",
    icon: Rocket,
    questions: [
      {
        question: "How do I set up my business?",
        answer:
          "Register, verify your email, then onboarding walks you through your business details, your first location, a first product, and a plan. You can add more locations and products at any time.",
      },
      {
        question: "Where do I add products and stock?",
        answer:
          "Open Products and choose Add product. Prices and stock are set per product, and opening stock is assigned to a location (a shop or warehouse).",
        links: [{ label: "Add a product", to: "/dashboard/products/add" }],
      },
      {
        question: "How do I bring my team in?",
        answer:
          "From the Team page, invite someone by email and pick a role. The owner and managers can invite; only the owner can make someone a manager.",
        links: [{ label: "Open team", to: "/team" }],
      },
      {
        question: "What does the free trial include?",
        answer:
          "New businesses get a 7-day trial with no card. When it ends you choose a plan. Reading your data always works, but writes such as products, invoices, and transfers need an active subscription.",
        links: [
          { label: "See plans", to: "/dashboard/settings/billing" },
        ],
      },
    ],
  },
  {
    id: "invoices",
    title: "Invoices and credit",
    description: "Part payments and “book me down”",
    icon: FileText,
    questions: [
      {
        question: "What do the invoice statuses mean?",
        answer:
          "Sent means issued and unpaid, partial means some money has landed, paid means the balance is zero, and void means it was cancelled. A voided invoice returns the stock it deducted.",
      },
      {
        question: "What does carrying a previous balance do?",
        answer:
          "It is the “book me down” move: when you turn it on for a new invoice, the customer’s open balance is added to the new bill and the older unpaid bills are marked carried forward. That way the debt is counted once and one payment clears it. Cancelling the new bill gives the balance back to the older bills.",
      },
      {
        question: "How do part payments work?",
        answer:
          "A payment settles the customer’s oldest open invoices first. Anything left over becomes credit on the customer, which the next invoice can use.",
        links: [{ label: "Open customers", to: "/dashboard/customers" }],
      },
      {
        question: "What happens at a customer’s credit limit?",
        answer:
          "The invoice is blocked once the customer would go past their credit limit. The owner can override it with a reason, which is recorded on the invoice.",
      },
      {
        question: "Can I cancel an invoice?",
        answer:
          "Owners and managers can void an invoice. It stops being payable, deducted stock is returned, and scheduled reminders are cancelled. Payments already recorded are not silently reversed.",
      },
      {
        question: "How does a customer pay?",
        answer:
          "Share the invoice on WhatsApp or copy its public link. The customer opens it without an account and pays with card or bank transfer through Paystack.",
      },
      {
        question: "Can I send a customer their full statement?",
        answer:
          "Yes. Open the customer and tap Statement to send a link on WhatsApp, or use the copy button to paste it anywhere. The statement shows all issued bills, what has been paid, and what is still outstanding, without an account; drafts and cancelled bills are left out. Open bills on the statement link straight to their payment page. If a link ever gets into the wrong hands, tap the reset button beside it to cancel the old link and issue a new one.",
      },
      {
        question: "Can I create an invoice without a connection?",
        answer:
          "Yes. Once you have opened Ownashop online on this phone, your customers, locations, and products are saved for offline use. An invoice created offline is saved on this phone and sent automatically when you are back online. Your server invoice list and invoice details are not saved on the phone, so only invoices created or saved there while offline are available without a connection. Stock and credit are checked when it syncs; if stock is short, it shows as needing attention so you can adjust the quantity and retry or discard it. A saved cash or bank-transfer payment that cannot send stays listed with the reason until you retry or discard it, and discarding asks for confirmation.",
      },
      {
        question: "What happens to offline invoices and payments if I sign out?",
        answer:
          "Signing out, deleting your account, or signing in with another account on the same phone clears the saved catalogue, unsynced invoices, and queued cash payments from this device. Sync anything you need before you sign out.",
      },
    ],
  },
  {
    id: "payments",
    title: "Payments and receipts",
    description: "Real alerts, part payments, and receipts",
    icon: CreditCard,
    questions: [
      {
        question: "How do I know a payment alert is real?",
        answer:
          "Only trust what Ownashop shows as received. A bank-alert text or transfer screenshot is not proof; Ownashop records online money only when Paystack confirms it, or when your team records cash or a bank transfer it has actually seen.",
      },
      {
        question: "Can the same payment be counted twice?",
        answer:
          "No. Paystack can retry the same notification, but Ownashop claims each payment once, so a repeated alert cannot credit an invoice twice.",
      },
      {
        question: "How do I record cash or a manual payment?",
        answer:
          "Open the invoice and record a payment with the amount and method. Any team role can do this, and the invoice status updates immediately.",
      },
      {
        question: "Can I record a cash payment without a connection?",
        answer:
          "Yes, on an invoice that is already open on your phone. The payment is saved on this device and sent when you are back online; it is not counted twice if the connection drops. Card payments and customer checkout still need a connection.",
      },
      {
        question: "Where is the receipt?",
        answer:
          "When the customer has an email, a receipt is queued automatically. You can also download the PDF receipt or share it on WhatsApp from the payment page.",
        links: [{ label: "Open payments", to: "/dashboard/payments" }],
      },
    ],
  },
  {
    id: "stock",
    title: "Stock and transfers",
    description: "Locations, moving stock, low-stock alerts",
    icon: Truck,
    questions: [
      {
        question: "What is the difference between an adjustment and a count?",
        answer:
          "An adjustment fixes one product at one location (damaged, lost, found) with a reason. A stocktake counts many products at once and records only the differences, so it is the right tool for a full shelf check.",
      },
      {
        question: "How does moving stock between locations work?",
        answer:
          "Request a transfer, mark it on the way, then receive it at the destination. Stock leaves the source when it is dispatched, and each step is one-way, so a transfer cannot be sent or received twice.",
        links: [{ label: "Move stock", to: "/dashboard/transfers/move-stock" }],
      },
      {
        question: "When will I be warned about low stock?",
        answer:
          "A location is flagged when it is empty, at or under its low-stock threshold (or a product’s reorder point), or when sales suggest it will run out before your restock lead time. Alerts are emailed at most once per product per day.",
      },
      {
        question: "Why don’t I see a run-out estimate?",
        answer:
          "An estimate needs at least 7 days of history and 3 units sold. With less than that, Ownashop says so instead of guessing. When it does estimate, days are rounded down so you are warned early.",
      },
      {
        question: "What are “Rebalance stock” suggestions?",
        answer:
          "When one location is about to run out and another has spare stock of the same product, the transfers page suggests how much to move. Nothing moves automatically; you review it first.",
        links: [{ label: "Open transfers", to: "/dashboard/transfers" }],
      },
      {
        question: "How is stock deducted?",
        answer:
          "Stock leaves a location once, when an invoice is issued, not when the customer pays. Voiding the invoice puts it back.",
      },
      {
        question: "What if I return goods to a supplier or the supplier cannot fill the rest of an order?",
        answer:
          "On a purchase order, Return to supplier takes received units out of stock at the delivery location and records the reason. Cancel remaining cancels only what has not arrived yet, leaving received stock alone; cancel the whole remainder to close the order.",
        links: [{ label: "Open purchase orders", to: "/dashboard/purchase-orders" }],
      },
    ],
  },
  {
    id: "billing",
    title: "Billing and plans",
    description: "Renewing, changing plan, receipts",
    icon: CreditCard,
    questions: [
      {
        question: "What plans are available?",
        answer:
          "Monthly, six-month, and yearly plans, paid through Paystack. The longer plans cost less per month.",
        links: [{ label: "Open billing", to: "/dashboard/settings/billing" }],
      },
      {
        question: "What happens when I cancel?",
        answer:
          "Cancelling stops the renewal but keeps your access until the end of the period you already paid for. There is no automatic refund; the refund terms list the cases we cover. Before the period ends, the owner can resume renewal from Billing.",
      },
      {
        question: "Can I cancel my free trial?",
        answer:
          "Yes. The owner can stop trial reminders from Settings → Billing. Your trial still runs to its end date, you are not charged automatically, and you can choose a plan at any time.",
      },
      {
        question: "My renewal payment failed. What should I do?",
        answer:
          "Open Settings → Billing and choose Update card to open Paystack’s secure page. Paystack can then retry the renewal, and we also email reminders. If the renewal is still not paid, access ends and you can choose a plan again.",
      },
      {
        question: "Who can manage billing?",
        answer:
          "Only the business owner can start a trial, pay, or cancel. Managers and staff can keep working under the plan the owner set.",
      },
      {
        question: "Where are my payment receipts?",
        answer:
          "Under Settings → Billing you can see the current plan and past subscription payments.",
      },
    ],
  },
  {
    id: "team",
    title: "Team and access",
    description: "Roles, invitations, and removing access",
    icon: Users,
    questions: [
      {
        question: "What can each role do?",
        answer:
          "Staff run the shop: sell, manage stock, customers, and transfers. Managers also handle locations, void invoices, and invite or remove staff. Owners also handle billing, business profile, payout account, roles, and the default location.",
        links: [{ label: "See the full role summary", to: "/team" }],
      },
      {
        question: "How do invitations work?",
        answer:
          "An invitation is emailed as a link and expires after 7 days. It works for a new account or an existing one signed in as the invited email.",
      },
      {
        question: "Someone left the team. What happens to their access?",
        answer:
          "Removing a member ends their access immediately. Their records stay with the business, and the owner can invite them again later.",
      },
    ],
  },
  {
    id: "account",
    title: "Account and data",
    description: "Password, lockouts, export, and deletion",
    icon: ShieldCheck,
    questions: [
      {
        question: "I forgot my password.",
        answer:
          "Use Forgot password on the login screen to get a reset link by email.",
        links: [{ label: "Reset password", to: "/auth/forgot-password" }],
      },
      {
        question: "Why was my account locked?",
        answer:
          "After 5 wrong passwords the account is locked for 30 minutes. Waiting is the fix; the lockout ends on its own.",
      },
      {
        question: "Can I export or delete my data?",
        answer:
          "Yes. From Settings → Account you can download an export of your business records, or delete your account with your password and the word DELETE. An owner must remove active team members first.",
        links: [
          { label: "Account and security", to: "/dashboard/settings/account" },
        ],
      },
      {
        question: "How long is my data kept?",
        answer:
          "Active records are kept while the account is open. Unverified accounts are deleted after 30 days, and expired invitations and old failed emails are cleaned up too.",
        links: [{ label: "Read the privacy policy", to: "/privacy" }],
      },
    ],
  },
];

const matches = (topic: HelpTopic, query: string): HelpTopic | null => {  const topicMatches =
    topic.title.toLowerCase().includes(query) ||
    topic.description.toLowerCase().includes(query);
  const questions = topic.questions.filter(
    (entry) =>
      entry.question.toLowerCase().includes(query) ||
      (typeof entry.answer === "string" &&
        entry.answer.toLowerCase().includes(query)),
  );
  if (!topicMatches && questions.length === 0) return null;
  return {
    ...topic,
    questions: topicMatches ? topic.questions : questions,
  };
};

function QuestionBlock({ entry }: { entry: HelpQuestion }) {
  return (
    <div>
      <dt className="text-sm font-medium text-mainBlack">{entry.question}</dt>
      <dd className="mt-1 text-sm leading-6 text-softGray">{entry.answer}</dd>
      {entry.links && (
        <dd className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {entry.links.map((link) => (
            <Link
              className="text-sm font-medium text-mainGreen underline-offset-2 hover:underline"
              key={link.to + link.label}
              to={link.to}
            >
              {link.label}
            </Link>
          ))}
        </dd>
      )}
    </div>
  );
}

export default function HelpAndSupport() {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const phoneLabel = SUPPORT_PHONE.replace(
    /^(\+\d{3})(\d{3})(\d{3})(\d{4})$/,
    "$1 $2 $3 $4",
  );
  const filteredTopics = useMemo(
    () =>
      query
        ? topics
            .map((topic) => matches(topic, query))
            .filter((topic): topic is HelpTopic => topic !== null)
        : topics,
    [query],
  );

  return (
    <div className="container mx-auto px-4 pb-8">
      <header className="mx-auto max-w-3xl">
        <p className="text-sm font-medium text-softGray">Ownashop</p>
        <h1 className="mt-1 text-2xl font-semibold text-mainBlack lg:text-3xl">
          Help and support
        </h1>
        <p className="mt-2 text-sm leading-6 text-softGray">
          Short answers for the things traders actually ask, from stock counts
          to “is this payment alert real?”
        </p>
      </header>

      <div className="mx-auto mt-6 max-w-3xl space-y-8">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-softGray"
          />
          <Input
            aria-label="Search help"
            className="h-12 rounded-xl border-border-soft bg-surface-subtle pl-11"
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Search invoices, customers, or a topic…"
            type="search"
            value={search}
          />
        </div>

        {query ? (
          <section aria-labelledby="help-results">
            <h2
              className="text-sm font-medium text-softGray"
              id="help-results"
            >
              {filteredTopics.reduce(
                (total, topic) => total + topic.questions.length,
                0,
              )}{" "}
              result
              {filteredTopics.reduce(
                (total, topic) => total + topic.questions.length,
                0,
              ) === 1
                ? ""
                : "s"}{" "}
              for “{search.trim()}”
            </h2>
            {filteredTopics.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-softGray/40 bg-surface-subtle px-4 py-8 text-center">
                <p className="text-sm font-medium text-mainBlack">
                  Nothing matched that search.
                </p>
                <p className="mt-1 text-sm text-softGray">
                  Try a shorter word like “credit”, “transfer”, or “receipt”, or
                  email support below.
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-4">
                {filteredTopics.map((topic) => (
                  <section
                    className="rounded-2xl border border-border-soft bg-card p-4"
                    key={topic.id}
                  >
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-mainBlack">
                      <topic.icon
                        aria-hidden="true"
                        className="size-4 text-mainGreen"
                      />
                      {topic.title}
                    </h3>
                    <dl className="mt-3 space-y-4">
                      {topic.questions.map((entry) => (
                        <QuestionBlock entry={entry} key={entry.question} />
                      ))}
                    </dl>
                  </section>
                ))}
              </div>
            )}
          </section>
        ) : (
          <section aria-labelledby="help-topics">
            <h2
              className="text-sm font-medium text-softGray"
              id="help-topics"
            >
              Help topics
            </h2>
            <div className="mt-3 space-y-3">
              {filteredTopics.map((topic) => (
                <details
                  className="group rounded-2xl border border-border-soft bg-card"
                  key={topic.id}
                >
                  <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen [&::-webkit-details-marker]:hidden">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-mainGreen">
                      <topic.icon aria-hidden="true" className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-mainBlack">
                        {topic.title}
                      </span>
                      <span className="mt-0.5 block text-xs leading-5 text-softGray">
                        {topic.description}
                      </span>
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className="size-5 shrink-0 text-softGray transition-transform group-open:rotate-180"
                    />
                  </summary>
                  <dl className="space-y-4 border-t border-border-soft px-4 py-4">
                    {topic.questions.map((entry) => (
                      <QuestionBlock entry={entry} key={entry.question} />
                    ))}
                  </dl>
                </details>
              ))}
            </div>
          </section>
        )}

        <section aria-labelledby="help-support" className="space-y-3">
          <h2
            className="text-sm font-medium text-softGray"
            id="help-support"
          >
            Still stuck? Talk to a person
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <a
              className="flex items-center gap-3 rounded-2xl bg-brand-forest p-5 text-white transition-colors hover:bg-brand-forest-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
              href={`mailto:${SUPPORT_EMAIL}?subject=Ownashop%20support`}
            >
              <Mail aria-hidden="true" className="size-6 shrink-0" />
              <span className="min-w-0">
                <span className="block font-semibold">Email support</span>
                <span className="mt-0.5 block truncate text-xs text-white/70">
                  {SUPPORT_EMAIL}
                </span>
              </span>
            </a>
            <a
              className="flex items-center gap-3 rounded-2xl bg-surface-subtle p-5 transition-colors hover:bg-border-soft/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
              href={`tel:${SUPPORT_PHONE}`}
            >
              <Phone
                aria-hidden="true"
                className="size-6 shrink-0 text-mainGreen"
              />
              <span className="min-w-0">
                <span className="block font-semibold text-mainBlack">
                  Call us
                </span>
                <span className="mt-0.5 block text-xs text-softGray">
                  {phoneLabel}
                </span>
              </span>
            </a>
            <Link
              className="flex items-center gap-3 rounded-2xl bg-surface-subtle p-5 transition-colors hover:bg-border-soft/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
              to="/status"
            >
              <Activity
                aria-hidden="true"
                className="size-6 shrink-0 text-mainGreen"
              />
              <span className="min-w-0">
                <span className="block font-semibold text-mainBlack">
                  Check service status
                </span>
                <span className="mt-0.5 block text-xs text-softGray">
                  Is Ownashop up right now?
                </span>
              </span>
            </Link>
          </div>
          <p className="flex items-start gap-2 text-xs leading-5 text-softGray">
            <Lightbulb
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-status-low"
            />
            Include the invoice or transfer number and what you expected to
            happen.
          </p>
          <p className="pt-2 text-sm font-semibold text-mainGreen">
            <Link
              className="underline-offset-2 hover:underline"
              to="/privacy"
            >
              Privacy policy
            </Link>
          </p>
        </section>
      </div>
    </div>
  );
}
