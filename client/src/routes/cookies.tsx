import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { SUPPORT_EMAIL } from "@/lib/constants";
import { openConsentPreferences } from "@/lib/consent";

const storage = [
  [
    "ownashop.session_token",
    "Cookie",
    "Required",
    "Keeps you signed in. Http-only, same-site lax, 24 hours with an hourly refresh. Set by the API, removed on logout.",
  ],
  [
    "sbarOwnashop",
    "Cookie",
    "Preference",
    "Whether the dashboard sidebar is expanded, kept for a year so it stays as you left it.",
  ],
  [
    "ownashop:consent",
    "Local storage",
    "Required",
    "The privacy choice you made here, so we do not ask again.",
  ],
  [
    "ownashop-theme",
    "Local storage",
    "Preference",
    "Light, dark, or system appearance.",
  ],
  [
    "ownashop:onboarding:progress",
    "Local storage",
    "Preference",
    "Your unfinished onboarding answers, so a reload resumes the same step. Expires after 30 days.",
  ],
  [
    "ownashop.pending-payments.v1",
    "Local storage",
    "Required",
    "Cash or manual invoice payments recorded without a connection, waiting to sync. Cleared on logout, account deletion, or when another user signs in.",
  ],
  [
    "ownashop.offline.user",
    "Local storage",
    "Required",
    "Remembers which account the offline data on this device belongs to, so another account signing in clears it first.",
  ],
  [
    "ownashop-offline",
    "IndexedDB",
    "Required",
    "Your cached customers, locations, and products for offline invoicing, plus invoices created or saved on this device waiting to sync. It does not cache your server invoice list or invoice details. Cleared on logout, account deletion, or when another user signs in.",
  ],
  [
    "ownashop:onboarding:storeId",
    "Session storage",
    "Preference",
    "Legacy location for the store created during onboarding. Cleared when onboarding completes.",
  ],
  [
    "PostHog entries",
    "Local storage",
    "Analytics (opt-in)",
    "Identifiers, including your internal user id, and queued events for product analytics. Written only after you accept analytics.",
  ],
];

export default function CookiePolicy() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-12">
      <p className="text-sm font-medium text-softGray">Ownashop</p>
      <h1 className="mt-1 text-2xl font-semibold text-mainBlack lg:text-3xl">
        Cookie Policy
      </h1>
      <p className="mt-2 text-sm leading-6 text-softGray">
        What this website stores in your browser, why, and how to change your
        mind. No advertising or marketing trackers are used.
      </p>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold text-mainBlack">
          What we store
        </h2>
        <dl className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card">
          {storage.map(([name, kind, category, purpose]) => (
            <div className="flex flex-col gap-1 px-4 py-3" key={name}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-sm font-medium text-mainBlack">{name}</dt>
                <dd className="text-micro font-semibold text-mainGreen">
                  {category}
                </dd>
              </div>
              <dd className="text-sm text-softGray">
                {kind} - {purpose}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold text-mainBlack">
          Analytics and error monitoring
        </h2>
        <p className="text-sm leading-6 text-softGray">
          Product analytics (PostHog) is off until you accept it, and it is
          disabled entirely in local development. It uses local storage instead
          of cookies. Error monitoring (Sentry) sets no cookies and receives
          only a crash's error, stack trace, page, and internal user id - with
          cookies, headers, and request bodies stripped.
        </p>
        <p className="text-sm leading-6 text-softGray">
          Payments, email, and image hosting are handled by our service
          providers when you use those features; see the{" "}
          <Link
            className="font-medium text-mainGreen underline-offset-2 hover:underline"
            to="/privacy"
          >
            Privacy Policy
          </Link>{" "}
          for how data is handled.
        </p>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold text-mainBlack">
          Change or withdraw your choice
        </h2>
        <p className="text-sm leading-6 text-softGray">
          Use the button below to reopen your preferences, or clear this site's
          data in your browser settings (the signed-in cookie is removed when
          you log out).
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
        <h2 className="text-lg font-semibold text-mainBlack">Questions</h2>
        <p className="text-sm leading-6 text-softGray">
          Email{" "}
          <a
            className="font-medium text-mainGreen underline-offset-2 hover:underline"
            href={`mailto:${SUPPORT_EMAIL}?subject=Cookie%20question`}
          >
            {SUPPORT_EMAIL}
          </a>
          .
        </p>
      </section>

      <div className="mt-10 flex flex-wrap gap-4 text-sm font-medium">
        <Link
          className="text-mainGreen underline-offset-2 hover:underline"
          to="/privacy"
        >
          Privacy Policy
        </Link>
        <Link
          className="text-mainGreen underline-offset-2 hover:underline"
          to="/terms"
        >
          Terms of Use
        </Link>
        <Link
          className="text-mainGreen underline-offset-2 hover:underline"
          to="/auth/register"
        >
          Back to sign up
        </Link>
      </div>
    </div>
  );
}
