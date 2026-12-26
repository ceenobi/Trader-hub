import { useEffect, useRef } from "react";
import { isRouteErrorResponse, useRouteError } from "react-router";
import { RotateCcw, SearchX, ShieldAlert, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";

export default function AdminErrorBoundary() {
  const error = useRouteError();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const isRouteError = isRouteErrorResponse(error);
  const status = isRouteError ? error.status : null;
  const isNotFound = status === 404;
  const isDenied = status === 401 || status === 403;

  const { title, copy, icon: Icon, chip } = isNotFound
    ? {
        title: "Admin page not found",
        copy: "This admin address does not exist. Pick a section from the navigation to continue.",
        icon: SearchX,
        chip: "bg-lime text-lime-ink",
      }
    : isDenied
      ? {
          title: "Admin access required",
          copy: "Your session may have ended, or this account cannot open the admin portal. Sign in again with a staff account.",
          icon: ShieldAlert,
          chip: "bg-surface-warm text-warm-ink",
        }
      : {
          title: "Something went wrong",
          copy: "The admin portal could not load this page. Try again, and if it keeps happening, sign out and back in.",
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
    <main className="grid min-h-svh place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-lg">
        <a
          aria-label="Ownashop admin"
          className="mx-auto mb-6 flex w-fit items-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-mainGreen"
          href="/admin/overview"
        >
          <span className="grid size-9 place-items-center rounded-xl bg-ink-950 text-lime">
            <ShieldAlert aria-hidden="true" className="size-4" />
          </span>
          <span className="font-heading text-base font-bold tracking-tight text-foreground">
            Ownashop Admin
          </span>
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
            className="mt-5 font-heading text-heading font-bold tracking-tight text-foreground outline-none"
            ref={headingRef}
            tabIndex={-1}
          >
            {title}
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-body leading-6 text-muted-foreground">
            {copy}
          </p>

          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {isDenied ? (
              <>
                <ButtonLink className="h-11" to="/admin/login">
                  Sign in again
                </ButtonLink>
                <ButtonLink
                  className="h-11"
                  to="/admin/overview"
                  variant="outline"
                >
                  Overview
                </ButtonLink>
              </>
            ) : (
              <>
                <Button
                  className="h-11"
                  onClick={() => window.location.reload()}
                >
                  <RotateCcw aria-hidden="true" />
                  Try again
                </Button>
                <ButtonLink
                  className="h-11"
                  to="/admin/overview"
                  variant="outline"
                >
                  Back to overview
                </ButtonLink>
              </>
            )}
          </div>

          {detail && (
            <details className="mt-6 text-left">
              <summary className="cursor-pointer rounded-md text-micro font-medium text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                Technical details
              </summary>
              <p className="mt-2 wrap-break-word rounded-xl bg-surface-subtle px-3 py-2 font-mono text-micro leading-5 text-muted-foreground">
                {detail}
              </p>
            </details>
          )}
        </section>
      </div>
    </main>
  );
}
