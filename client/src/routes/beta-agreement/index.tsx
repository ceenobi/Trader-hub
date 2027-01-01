import { Link } from "react-router";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBetaAgreement } from "@/features/legal/api";
import { formatDate } from "@/lib/utils";

export default function BetaAgreementPage() {
  const query = useBetaAgreement();

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-12">
      <p className="text-sm font-medium text-softGray">Ownashop</p>
      <h1 className="mt-1 text-2xl font-semibold text-mainBlack lg:text-3xl">
        Beta Agreement
      </h1>

      {query.isPending || (query.isFetching && !query.data) ? (
        <div
          className="mt-8 flex items-center gap-2 text-sm text-softGray"
          role="status"
        >
          <Loader2
            aria-hidden="true"
            className="size-4 animate-spin motion-reduce:animate-none"
          />
          Loading the Beta Agreement…
        </div>
      ) : query.isError ? (
        <div className="mt-8" role="alert">
          <p className="text-sm leading-6 text-softGray">
            We couldn’t load the Beta Agreement right now. Check your connection
            and try again.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {query.isFetching ? (
              <Loader2
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            {query.isFetching ? "Trying again…" : "Try again"}
          </Button>
        </div>
      ) : query.data?.enabled ? (
        <article className="mt-8">
          <h2 className="text-xl font-semibold text-mainBlack">
            {query.data.title}
          </h2>
          <p className="mt-2 text-sm text-softGray">
            Version {query.data.version} · Effective{" "}
            {formatDate(query.data.effectiveDate)}
          </p>
          <div className="mt-8 space-y-8">
            {query.data.sections.map((section, index) => (
              <section key={`${section.heading}-${index}`} className="space-y-3">
                <h3 className="text-lg font-semibold text-mainBlack">
                  {section.heading}
                </h3>
                {section.paragraphs.map((paragraph, paragraphIndex) => (
                  <p
                    key={paragraphIndex}
                    className="whitespace-pre-line text-sm leading-6 text-softGray"
                  >
                    {paragraph}
                  </p>
                ))}
              </section>
            ))}
          </div>
        </article>
      ) : (
        <div className="mt-8 space-y-3">
          <div className="flex items-start gap-3 rounded-2xl border border-border-soft bg-card p-4">
            <AlertCircle
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-softGray"
            />
            <p className="text-sm leading-6 text-softGray">
              No beta agreement is currently published. If Ownashop asks you to
              accept a beta agreement during registration or when joining a
              team, the approved text will appear here.
            </p>
          </div>
        </div>
      )}

      <div className="mt-10 flex flex-wrap gap-4 text-sm font-medium">
        <Link
          className="text-mainGreen underline-offset-2 hover:underline"
          to="/auth/register"
        >
          Back to sign up
        </Link>
        <Link
          className="text-mainGreen underline-offset-2 hover:underline"
          to="/privacy"
        >
          Privacy Policy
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
