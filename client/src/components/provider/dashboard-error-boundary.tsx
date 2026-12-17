import { isRouteErrorResponse, useRouteError } from "react-router";
import { ButtonLink } from "@/components/ui/button-link";

/**
 * Page-level boundary inside the dashboard layout, so a broken page keeps the
 * sidebar and header usable.
 */
export default function DashboardErrorBoundary() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? error.statusText || `The request failed (${error.status}).`
    : error instanceof Error
      ? error.message
      : "Something went wrong.";

  return (
    <section
      className="mx-auto flex max-w-xl flex-col items-center rounded-2xl border border-border-soft bg-card px-6 py-12 text-center shadow-card"
      role="alert"
    >
      <h1 className="font-heading text-title font-bold tracking-tight text-mainBlack">
        This page could not load
      </h1>
      <p className="mt-2 max-w-md text-body leading-6 text-softGray">{message}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <ButtonLink className="h-11 rounded-full" to="/dashboard">
          Back to dashboard
        </ButtonLink>
        <button
          className="h-11 rounded-full border border-border-soft bg-card px-4 text-sm font-medium text-mainBlack hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
          onClick={() => window.location.reload()}
          type="button"
        >
          Try again
        </button>
      </div>
    </section>
  );
}
