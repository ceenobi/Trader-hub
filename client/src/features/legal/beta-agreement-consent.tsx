import { useId } from "react";
import { Link } from "react-router";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BETA_AGREEMENT_REQUIRED_MESSAGE } from "@/lib/beta-agreement";
import { cn, formatDate } from "@/lib/utils";
import type { BetaAgreementStatus } from "@/types";

type BetaAgreementConsentProps = {
  status: BetaAgreementStatus | undefined;
  isLoading: boolean;
  isError: boolean;
  isRetrying?: boolean;
  onRetry: () => void;
  accepted: boolean;
  onAcceptedChange: (accepted: boolean) => void;
  className?: string;
};

/**
 * Required consent row while the server beta agreement gate is active.
 * Disabled renders nothing so existing forms look unchanged; loading/error
 * never renders a checkbox and callers keep submit blocked until resolved.
 */
export function BetaAgreementConsent({
  status,
  isLoading,
  isError,
  isRetrying = false,
  onRetry,
  accepted,
  onAcceptedChange,
  className,
}: BetaAgreementConsentProps) {
  const checkboxId = useId();
  const hintId = useId();

  if (status?.enabled === false) return null;

  if (status?.enabled) {
    return (
      <div
        className={cn(
          "rounded-xl border border-border-soft bg-card p-3",
          className,
        )}
      >
        <label
          htmlFor={checkboxId}
          className="flex min-h-11 cursor-pointer items-start gap-3"
        >
          <input
            id={checkboxId}
            type="checkbox"
            aria-describedby={!accepted ? hintId : undefined}
            className="my-3 size-5 shrink-0 accent-mainGreen focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            checked={accepted}
            onChange={(event) => onAcceptedChange(event.target.checked)}
          />
          <span className="py-2.5 text-sm leading-6 text-softGray">
            I have read and accept the Beta Agreement (version{" "}
            {status.version}, effective {formatDate(status.effectiveDate)}).
          </span>
        </label>
        <Link
          to="/beta-agreement"
          target="_blank"
          rel="noreferrer"
          className="ml-8 inline-flex min-h-11 items-center text-sm font-semibold text-mainGreen underline-offset-2 hover:underline"
        >
          Read the Beta Agreement
        </Link>
        {!accepted && (
          <p
            id={hintId}
            className="mt-1 text-xs leading-5 text-softGray"
            role="status"
          >
            {BETA_AGREEMENT_REQUIRED_MESSAGE}
          </p>
        )}
      </div>
    );
  }

  if (isLoading) {
    return (
      <div
        className={cn(
          "flex min-h-11 items-center gap-2 rounded-xl border border-border-soft bg-card p-3 text-sm text-softGray",
          className,
        )}
        role="status"
      >
        <Loader2
          aria-hidden="true"
          className="size-4 animate-spin motion-reduce:animate-none"
        />
        Checking the Beta Agreement…
      </div>
    );
  }

  if (isError) {
    return (
      <div
        className={cn(
          "rounded-xl border border-border-soft bg-card p-3 text-sm text-softGray",
          className,
        )}
        role="alert"
      >
        <p>
          We couldn’t load the Beta Agreement. Check your connection and try
          again.
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-2 min-h-11 rounded-full"
          disabled={isRetrying}
          onClick={onRetry}
        >
          {isRetrying ? (
            <Loader2
              aria-hidden="true"
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            <RefreshCw aria-hidden="true" />
          )}
          {isRetrying ? "Trying again…" : "Try again"}
        </Button>
      </div>
    );
  }

  return null;
}
