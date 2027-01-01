import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { PRIVACY_EMAIL } from "@/lib/constants";
import { openConsentPreferences } from "@/lib/consent";

const retention = [
  ["Active account and business records", "Kept while the account is open."],
  ["Unverified accounts", "Deleted 30 days after registration."],
  ["Expired team invitations", "Deleted after their 7-day expiry."],
  ["Queued email records", "Deleted after sending, or 30 days after a failure."],
  ["Activity log", "Kept 12 months, then deleted automatically."],
  ["Sessions", "Deleted on logout, reset, or deletion; otherwise they expire."],
  ["Identity verification records", "Masked submission history is kept with the business record while the account is open."],
  ["Deleted accounts", "Records deleted immediately, including customers, invoices, payments, and verification submissions; images within about 24 hours."],
];

export default function PrivacyPolicy() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-12">
      <p className="text-sm font-medium text-softGray">Ownashop</p>
      <h1 className="mt-1 text-2xl font-semibold text-mainBlack lg:text-3xl">
        Privacy and data retention
      </h1>
      <p className="mt-2 text-sm leading-6 text-softGray">
        This is a plain-language summary of how Ownashop handles personal data.
        It is a product policy, not legal advice.
      </p>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold text-mainBlack">Who we are</h2>
        <p className="text-sm leading-6 text-softGray">
          Ownashop is operated from 1 Awoyokun Street, Onipanu, Lagos, Nigeria.
          For anything in this policy - including a request to see, correct or
          delete your data - email{" "}
          <a
            className="font-medium text-mainGreen underline"
            href={`mailto:${PRIVACY_EMAIL}`}
          >
            {PRIVACY_EMAIL}
          </a>
          . We aim to answer within 30 days.
        </p>
        <p className="text-sm leading-6 text-softGray">
          For a business's own customer records, the business is the controller
          and Ownashop only stores them on its behalf. If you are a customer of a
          business that uses Ownashop, contact that business first; we cannot hand
          over or change its records without its instruction.
        </p>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold text-mainBlack">What we collect</h2>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-softGray">
          <li>
            <strong className="text-mainBlack">Account data:</strong> name,
            email, phone, hashed password, verification status, last login, and
            team role.
          </li>
          <li>
            <strong className="text-mainBlack">
              Beta agreement acceptance:
            </strong>{" "}
            if you accept a beta agreement, we record the version you accepted
            and the date and time you accepted it on your account and, when you
            join by invitation, on the invitation record.
          </li>
          <li>
            <strong className="text-mainBlack">Business data:</strong> business
            name, locations, products, prices, stock, transfers, team
            membership, invitations, subscription status, and online collections
            totals used for verification limits.
          </li>
          <li>
            <strong className="text-mainBlack">
              Identity verification data:
            </strong>{" "}
            when a business owner chooses to verify the business, the BVN or NIN
            number is sent to our identity verification provider (Prembly) and
            the record it returns is compared on our server with the full name
            and date of birth the owner entered. Ownashop does not store the
            full BVN or NIN, photos, the provider's record, or the verification
            form's name and date of birth. We keep only the result, the provider
            reference, and the last 4 digits of the ID, together with any admin
            review note. Verification is optional and is not required to create
            an account.
          </li>
          <li>
            <strong className="text-mainBlack">
              AI order capture (optional):
            </strong>{" "}
            this is off unless the deployment configures AI and the business
            owner turns it on. When used, the text, photo, or voice note you
            submit is sent to our AI sub-processor through OpenCode's inference
            API: DeepSeek extracts order details from text and photos, and
            Whisper transcribes voice notes. The result is a draft you review
            before saving, and Ownashop does not store order photos on its
            servers.
          </li>
          <li>
            <strong className="text-mainBlack">Your customer records:</strong>{" "}
            the customers you create so you can bill them - name, phone, an
            optional email, any note you add, and their credit balance. You
            decide what to enter and you are responsible for telling your
            customers you keep it. We only store it for you, and we never
            contact or market to them.
          </li>
          <li>
            <strong className="text-mainBlack">Operational data:</strong>{" "}
            sessions, rate-limit counters, queued emails, and product images.
          </li>
          <li>
            <strong className="text-mainBlack">Activity log:</strong> a record
            of who did what in your business - sign-ins and failed sign-ins,
            team and role changes, price and cost edits, invoices, payments,
            refunds, and settings changes - with the time, the account that did
            it, and the IP address and browser it came from. It is there so you
            can answer "who changed this?" and so support access to your
            account is never silent. It is not used for advertising or
            profiling, and it holds no passwords, tokens, or customer details.
          </li>
        </ul>
        <p className="text-sm leading-6 text-softGray">
          We do not store card details. Payments are processed by Paystack.
        </p>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold text-mainBlack">
          How long we keep it
        </h2>
        <dl className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card">
          {retention.map(([label, value]) => (
            <div
              className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:justify-between sm:gap-6"
              key={label}
            >
              <dt className="text-sm font-medium text-mainBlack">{label}</dt>
              <dd className="text-sm text-softGray sm:text-right">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold text-mainBlack">
          Analytics and error monitoring
        </h2>
        <p className="text-sm leading-6 text-softGray">
          Both are optional and only active when the deployment configures them.
          Product analytics records page paths and a few named events (for
          example "invoice issued" or a home-page call-to-action click) under
          your internal user id and team role,
          never your name, email, phone, customer details, or invoice contents.
          Error monitoring records a crash's error, stack trace, page, and user
          id, with cookies, headers, and request bodies stripped. Neither is
          used for advertising. Autocapture and session recording are disabled.
        </p>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold text-mainBlack">
          Who processes it
        </h2>
        <p className="text-sm leading-6 text-softGray">
          We use service providers to run the product: hosting and databases
          (Render, MongoDB Atlas, Upstash), payments (Paystack), email delivery
          (Brevo), image hosting (Cloudinary), identity verification (Prembly,
          only when a business submits a BVN or NIN), AI order capture
          (OpenCode's inference API, with DeepSeek for order extraction and
          Whisper for voice transcription, only when the deployment configures
          AI and the business owner turns it on), and - only when a deployment
          configures them - product analytics (PostHog) and error monitoring
          (Sentry). They process data on our behalf, only for those purposes,
          and some of them store it outside Nigeria. We do not sell personal
          data or share it with advertisers or data brokers.
        </p>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold text-mainBlack">
          Cookies and tracking
        </h2>
        <p className="text-sm leading-6 text-softGray">
          A required cookie keeps you signed in. To let you keep working
          without a connection, this browser also keeps a copy of your
          customers, locations, products, invoices created or saved on the
          device while waiting to sync, and queued cash or manual payments on
          your device. It does not keep a copy of your server invoice list or
          invoice details; signing out or deleting your account clears it.
          Analytics is off until you accept it, and you can change or withdraw
          that choice any time. The{" "}
          <Link
            className="font-medium text-mainGreen underline-offset-2 hover:underline"
            to="/cookies"
          >
            Cookie Policy
          </Link>{" "}
          lists everything stored in your browser.
        </p>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 rounded-full"
          onClick={openConsentPreferences}
        >
          Cookie preferences
        </Button>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold text-mainBlack">Your choices</h2>
        <p className="text-sm leading-6 text-softGray">
          You can export your business records from Settings → Account →
          Download my data, or delete your account there with your password and
          the word DELETE. An owner must remove active team members first.
        </p>
        <p className="text-sm leading-6 text-softGray">
          Questions about your data? Email{" "}
          <a
            className="font-medium text-mainGreen underline-offset-2 hover:underline"
            href={`mailto:${PRIVACY_EMAIL}?subject=Privacy%20question`}
          >
            {PRIVACY_EMAIL}
          </a>
          .
        </p>
      </section>

      <div className="mt-10 flex flex-wrap gap-4 text-sm font-medium">
        <Link
          className="text-mainGreen underline-offset-2 hover:underline"
          to="/auth/register"
        >
          Back to sign up
        </Link>
        <Link
          className="text-mainGreen underline-offset-2 hover:underline"
          to="/terms"
        >
          Terms of Use
        </Link>
        <Link
          className="text-mainGreen underline-offset-2 hover:underline"
          to="/dashboard/help"
        >
          Help and support
        </Link>
      </div>
    </div>
  );
}
