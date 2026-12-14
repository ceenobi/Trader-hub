import { Link } from "react-router";

/**
 * Public landing. Kept deliberately claim-free until the marketing page is
 * designed: only what the product actually is, and where to go next.
 */
export default function Home() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background px-6 text-center">
      <img
        src="/logo-green.svg"
        alt="Ownashop"
        className="h-12 w-auto dark:brightness-0 dark:invert"
      />
      <div className="space-y-2">
        <h1 className="text-display font-semibold text-mainBlack lg:text-display-lg">
          Ownashop
        </h1>
        <p className="mx-auto max-w-md text-base text-softGray lg:text-lg">
          Your shop, your stock, your money - in one place.
        </p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          to="/auth/register"
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-mainGreen px-6 font-medium text-white hover:bg-mainGreen/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
        >
          Create account
        </Link>
        <Link
          to="/auth/login"
          className="inline-flex min-h-11 items-center justify-center rounded-full border border-border-soft bg-card px-6 font-medium text-mainBlack hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
        >
          Log in
        </Link>
      </div>
      <Link
        to="/privacy"
        className="text-caption text-softGray underline-offset-2 hover:underline"
      >
        Privacy Policy
      </Link>
    </main>
  );
}
