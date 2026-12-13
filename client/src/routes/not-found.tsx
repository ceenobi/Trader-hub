import { Compass, House, LayoutDashboard, LogIn } from "lucide-react";
import { useLocation } from "react-router";
import { ButtonLink } from "@/components/ui/button-link";

/**
 * Catch-all for unknown URLs. The same page renders standalone at the root
 * and inside the dashboard shell, so the actions depend on where the miss
 * happened. Real errors still go to the route ErrorBoundary.
 */
export default function NotFound() {
  const { pathname } = useLocation();
  const inDashboard = pathname.startsWith("/dashboard");

  return (
    <section className="mx-auto flex min-h-[60vh] w-full max-w-xl flex-col items-center justify-center px-4 py-16 text-center">
      <span className="grid size-14 place-items-center rounded-2xl bg-brand-soft text-mainGreen">
        <Compass aria-hidden="true" className="size-7" />
      </span>
      <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-softGray">
        404
      </p>
      <h1 className="mt-1 text-2xl font-semibold text-mainBlack">
        We couldn’t find that page
      </h1>
      <p className="mt-2 max-w-md text-sm leading-6 text-softGray">
        The link may be old or mistyped. Nothing has been lost — your business
        data is safe.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        {inDashboard ? (
          <ButtonLink className="h-11 rounded-full" to="/dashboard">
            <LayoutDashboard aria-hidden="true" />
            Back to dashboard
          </ButtonLink>
        ) : (
          <>
            <ButtonLink className="h-11 rounded-full" to="/">
              <House aria-hidden="true" />
              Go home
            </ButtonLink>
            <ButtonLink
              className="h-11 rounded-full"
              to="/auth/login"
              variant="outline"
            >
              <LogIn aria-hidden="true" />
              Log in
            </ButtonLink>
          </>
        )}
      </div>
    </section>
  );
}
