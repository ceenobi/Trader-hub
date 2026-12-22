import { useEffect, useRef } from "react";
import { isRouteErrorResponse, useRouteError } from "react-router";
import { RotateCcw, SearchX, ShieldAlert, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { captureClientError } from "@/lib/sentry";

const reloadPage = () => window.location.reload();

/**
 * Root error element: covers a 404, a denied route, and an unexpected crash
 * before the dashboard shell exists. It stays standalone (plain anchors for
 * the logo) so it still renders when the failure is in the router itself.
 */
export default function ErrorBoundary() {
  const error = useRouteError();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (error) captureClientError(error);
  }, [error]);

  // Move focus to the message so screen readers announce the failure.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const isRouteError = isRouteErrorResponse(error);
  const status = isRouteError ? error.status : null;
  const isNotFound = status === 404;
  const isDenied = status === 401 || status === 403;

  const { title, copy, icon: Icon, chip } = isNotFound
    ? {
        title: "Page not found",
        copy: "This page may have moved, or the link is wrong. Check the address, or head back to where you started.",
        icon: SearchX,
        chip: "bg-lime text-lime-ink",
      }
    : isDenied
      ? {
          title: "You can't open this page",
          copy: "Your session may have ended, or this page belongs to another account. Sign in again, or go back home.",
          icon: ShieldAlert,
          chip: "bg-surface-warm text-warm-ink",
        }
      : {
          title: "Something went wrong",
          copy: "We couldn't load this page. It's usually temporary - try again, and if it keeps happening, come back in a few minutes.",
          icon: TriangleAlert,
          chip: "bg-status-out-bg text-status-out",
        };

  const detail = isRouteError
    ? [error.status, error.statusText, typeof error.data === "string" ? error.data : ""]
        .filter(Boolean)
        .join(" · ")
    : error instanceof Error
      ? error.message
      : "";

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-lg">
        <a
          aria-label="Ownashop home"
          className="mx-auto mb-6 flex w-fit items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-mainGreen"
          href="/"
        >
          <img
            alt="Ownashop"
            className="h-7 w-auto dark:brightness-0 dark:invert"
            src="/logo-green.svg"
          />
        </a>

        <section
          className="rounded-2xl border border-border-soft bg-card px-6 py-10 text-center shadow-card sm:px-10"
          role="alert"
        >
          <span
            aria-hidden="true"
            className={`mx-auto grid size-14 place-items-center rounded-2xl ${chip}`}
          >
            <Icon className="size-6" />
          </span>
          <h1
            className="mt-5 font-heading text-heading font-bold tracking-tight text-mainBlack outline-none"
            ref={headingRef}
            tabIndex={-1}
          >
            {title}
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-body leading-6 text-softGray">
            {copy}
          </p>

          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {isDenied ? (
              <>
                <ButtonLink className="h-11 rounded-full" to="/auth/login">
                  Sign in again
                </ButtonLink>
                <ButtonLink
                  className="h-11 rounded-full"
                  to="/"
                  variant="outline"
                >
                  Go home
                </ButtonLink>
              </>
            ) : isNotFound ? (
              <>
                <ButtonLink className="h-11 rounded-full" to="/">
                  Go home
                </ButtonLink>
                <ButtonLink
                  className="h-11 rounded-full"
                  to="/dashboard"
                  variant="outline"
                >
                  Back to dashboard
                </ButtonLink>
              </>
            ) : (
              <>
                <Button className="h-11 rounded-full" onClick={reloadPage}>
                  <RotateCcw aria-hidden="true" />
                  Try again
                </Button>
                <ButtonLink
                  className="h-11 rounded-full"
                  to="/"
                  variant="outline"
                >
                  Go home
                </ButtonLink>
              </>
            )}
          </div>

          {detail && (
            <details className="mt-6 text-left">
              <summary className="cursor-pointer rounded-md text-micro font-medium text-softGray focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen">
                Technical details
              </summary>
              <p className="mt-2 wrap-break-word rounded-xl bg-surface-subtle px-3 py-2 font-mono text-micro leading-5 text-softGray">
                {detail}
              </p>
            </details>
          )}
        </section>
      </div>
    </main>
  );
}
