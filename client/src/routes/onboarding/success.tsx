import { useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CircleAlert,
  Clock,
  Loader2,
  ReceiptText,
  RefreshCw,
} from "lucide-react";
import {
  Navigate,
  useNavigate,
  useOutletContext,
  useSearchParams,
} from "react-router";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { api } from "@/lib/api";
import { formatDate, formatNaira, queryClient } from "@/lib/utils";
import type { OnboardingOutletContext } from "./layout";
import type {
  BillingPlanId,
  CurrentSubscriptionResponse,
  SubscriptionCheckoutStatusResponse,
  SubscriptionPlansResponse,
} from "@/types";

const PLAN_FALLBACK_NAMES: Record<BillingPlanId, string> = {
  monthly: "Monthly plan",
  "six-months": "6-month plan",
  annual: "Yearly plan",
};

const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  past_due: "Payment due",
  trialing: "Free trial",
  non_renewing: "Active until period end",
  pending: "Pending",
  expired: "Expired",
};

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 py-4">
      <dt className="text-sm text-softGray">{label}</dt>
      <dd className="text-right text-sm font-semibold text-mainBlack">
        {value}
      </dd>
    </div>
  );
}

export default function OnboardingSuccess() {
  const [searchParams] = useSearchParams();
  const reference =
    searchParams.get("reference") ?? searchParams.get("trxref") ?? "";
  const isTrial = searchParams.get("trial") === "1";
  const navigate = useNavigate();
  const { resetOnboarding } = useOutletContext<OnboardingOutletContext>();

  const trialQuery = useQuery({
    queryKey: ["subscription-current"],
    queryFn: () =>
      api.get<CurrentSubscriptionResponse["body"]>("/subscriptions/current"),
    enabled: isTrial,
  });

  const statusQuery = useQuery({
    queryKey: ["subscription-checkout", reference],
    queryFn: () => {
      if (!reference) throw new Error("Missing payment reference.");
      return api.get<SubscriptionCheckoutStatusResponse["body"]>(
        `/subscriptions/checkout/${encodeURIComponent(reference)}`,
      );
    },
    enabled: Boolean(reference),
    retry: 1,
    refetchInterval: (query) =>
      query.state.data?.body.status === "pending" ? 3_000 : false,
  });

  const plansQuery = useQuery({
    queryKey: ["subscription-plans"],
    queryFn: () =>
      api.get<SubscriptionPlansResponse["body"]>("/subscriptions/plans"),
    enabled: Boolean(reference) || isTrial,
  });

  const checkout = statusQuery.data?.body;
  const plan = plansQuery.data?.body.find(
    (item) => item.id === checkout?.planId,
  );
  const isLoadingDetails = Boolean(reference) && statusQuery.isPending;
  const hasDetailsError = Boolean(reference) && statusQuery.isError && !checkout;
  const isPaymentPending = checkout?.status === "pending";
  const isPaymentFailed = checkout?.status === "failed";
  const isConfirmed = checkout?.status === "succeeded";
  const trialConfirmed = Boolean(trialQuery.data?.body);

  useEffect(() => {
    if (!isConfirmed && !trialConfirmed) return;
    resetOnboarding();
    void queryClient.invalidateQueries({ queryKey: ["session"] });
    void queryClient.invalidateQueries({ queryKey: ["subscription-current"] });
  }, [isConfirmed, resetOnboarding, trialConfirmed]);

  const planName = checkout
    ? (plan?.name ?? PLAN_FALLBACK_NAMES[checkout.planId])
    : "";
  const subscriptionStatus = checkout?.subscriptionStatus ?? "active";
  const statusLabel =
    SUBSCRIPTION_STATUS_LABELS[subscriptionStatus] ??
    subscriptionStatus.replaceAll("_", " ");
  const statusIsActive = subscriptionStatus === "active";
  const willRenew =
    subscriptionStatus !== "non_renewing" && subscriptionStatus !== "expired";

  const heading = isLoadingDetails
    ? "Checking your payment"
    : isPaymentPending
      ? "Confirming your payment"
      : hasDetailsError || isPaymentFailed
        ? "We couldn’t confirm that payment"
        : "You’re all set!";

  const description = isLoadingDetails
    ? "Hang on while we fetch the details of your completed checkout."
    : isPaymentPending
      ? "Please keep this page open while Paystack confirms the payment."
      : hasDetailsError
        ? "Your payment may still be confirmed, but we couldn’t load the receipt details. Try the check again."
        : isPaymentFailed
          ? "Paystack did not confirm this payment. If you were debited, please contact support before trying again."
          : "Your first payment went through and your subscription is active. Your account is ready to use.";

  if (isTrial) {
    const trial = trialQuery.data?.body;
    const trialPlan = plansQuery.data?.body.find(
      (item) => item.id === trial?.planId,
    );

    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center py-8 text-center sm:py-12">
        <div className="flex size-24 items-center justify-center rounded-full bg-mainGreen/10">
          {trialQuery.isPending ? (
            <Loader2
              aria-hidden="true"
              className="size-10 animate-spin text-mainGreen motion-reduce:animate-none"
            />
          ) : trialQuery.isError ? (
            <CircleAlert aria-hidden="true" className="size-10 text-destructive" />
          ) : (
            <Clock aria-hidden="true" className="size-10 text-mainGreen" />
          )}
        </div>

        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-mainGreen">
          {trialQuery.isPending
            ? "Setting up your trial"
            : trialQuery.isError
              ? "Trial status unavailable"
              : "Free trial started"}
        </p>
        <h1 className="mt-2 text-[40px] font-bold leading-16.25 text-mainBlack lg:text-[54px]">
          {trialQuery.isPending
            ? "Preparing your trial"
            : trialQuery.isError
              ? "We couldn’t load your trial"
              : "You’re all set!"}
        </h1>
        <p
          className="mt-2 w-full max-w-lg text-base font-medium leading-7 text-softGray lg:text-lg"
          role="status"
        >
          {trialQuery.isPending
            ? "Hang on while we confirm your 7-day free trial."
            : trialQuery.isError
              ? trialQuery.error.message
              : "Your business is ready to use. No card was charged and nothing will be charged automatically."}
        </p>

        {trial && (
          <div className="mt-8 w-full overflow-hidden rounded-2xl border border-border bg-card text-left shadow-sm">
            <div className="flex items-center gap-3 border-b border-border px-6 py-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mainGreen/10">
                <Clock aria-hidden="true" className="size-5 text-mainGreen" />
              </span>
              <div>
                <p className="font-semibold text-mainBlack">Trial summary</p>
                <p className="text-xs text-softGray">
                  Your first 7 days are on us.
                </p>
              </div>
            </div>
            <dl className="divide-y divide-border px-6">
              <DetailRow
                label="Plan"
                value={
                  trialPlan?.name ??
                  PLAN_FALLBACK_NAMES[trial.planId ?? "monthly"]
                }
              />
              {trialPlan && (
                <DetailRow
                  label="Price after trial"
                  value={formatNaira(trialPlan.amount)}
                />
              )}
              {trialPlan && (
                <DetailRow label="Billing" value={trialPlan.billingPeriod} />
              )}
              <DetailRow
                label="Status"
                value={
                  <span className="inline-flex rounded-full bg-mainGreen/10 px-2.5 py-1 text-xs font-semibold text-mainGreen">
                    Free trial
                  </span>
                }
              />
              <DetailRow
                label="Trial ends"
                value={formatDate(trial.trialEndsAt)}
              />
            </dl>
          </div>
        )}

        <div className="mt-8 flex w-full flex-col-reverse items-center justify-center gap-3 sm:flex-row">
          <Button
            className="h-12 w-full rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90 sm:w-auto sm:min-w-52"
            onClick={() => navigate("/dashboard", { replace: true })}
          >
            Go to dashboard <ArrowRight />
          </Button>
          <ButtonLink
            variant="outline"
            className="h-12 w-full rounded-full bg-card text-base sm:w-auto sm:min-w-40"
            to="/onboarding?step=4"
          >
            Choose a plan now
          </ButtonLink>
        </div>
      </div>
    );
  }

  if (!reference) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col items-center py-8 text-center sm:py-12">
      {isLoadingDetails || isPaymentPending ? (
        <div className="flex size-24 items-center justify-center rounded-full bg-mainGreen/10">
          <Loader2
            aria-hidden="true"
            className="size-10 animate-spin text-mainGreen motion-reduce:animate-none"
          />
        </div>
      ) : hasDetailsError || isPaymentFailed ? (
        <div className="flex size-24 items-center justify-center rounded-full bg-destructive/10">
          <CircleAlert
            aria-hidden="true"
            className="size-10 text-destructive"
          />
        </div>
      ) : (
        <img
          src="/Success%20Icon.png"
          alt="Payment successful"
          className="size-24"
        />
      )}

      <p className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-mainGreen">
        {hasDetailsError || isPaymentFailed
          ? "Payment needs attention"
          : isLoadingDetails || isPaymentPending
            ? "Confirming payment"
            : "Payment confirmed"}
      </p>
      <h1 className="mt-2 text-[40px] font-bold leading-16.25 text-mainBlack lg:text-[54px]">
        {heading}
      </h1>
      <p
        className="mt-2 w-full max-w-lg text-base font-medium leading-7 text-softGray lg:text-lg"
        role={hasDetailsError || isPaymentFailed ? "alert" : "status"}
        aria-live="polite"
      >
        {description}
      </p>

      {isConfirmed && checkout && (
        <div className="mt-8 w-full overflow-hidden rounded-2xl border border-border bg-card text-left shadow-sm">
          <div className="flex items-center gap-3 border-b border-border px-6 py-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mainGreen/10">
              <ReceiptText
                aria-hidden="true"
                className="size-5 text-mainGreen"
              />
            </span>
            <div>
              <p className="font-semibold text-mainBlack">
                Subscription summary
              </p>
              <p className="text-xs text-softGray">
                Your first payment has been confirmed.
              </p>
            </div>
          </div>

          <dl className="divide-y divide-border px-6">
            <DetailRow label="Plan" value={planName} />
            {plan && (
              <DetailRow
                label="Amount paid"
                value={formatNaira(plan.amount)}
              />
            )}
            {plan && (
              <DetailRow label="Billing" value={plan.billingPeriod} />
            )}
            <DetailRow
              label="Status"
              value={
                <span
                  className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                    statusIsActive
                      ? "bg-status-healthy-bg text-status-healthy"
                      : "bg-status-low-bg text-status-low"
                  }`}
                >
                  {statusLabel}
                </span>
              }
            />
            <DetailRow
              label={willRenew ? "Next billing date" : "Access ends"}
              value={formatDate(checkout.currentPeriodEnd)}
            />
          </dl>

          {reference && (
            <div className="border-t border-border bg-muted/40 px-6 py-4">
              <p className="text-xs text-softGray">Payment reference</p>
              <code
                className="mt-1 block break-all text-xs font-medium text-mainBlack"
                title={reference}
              >
                {reference}
              </code>
            </div>
          )}
        </div>
      )}

      {isConfirmed && (
        <p className="mt-5 max-w-lg text-sm leading-6 text-softGray">
          {willRenew
            ? "Your subscription renews automatically at the end of each billing period."
            : "Your subscription will not renew automatically. You can keep using Ownashop until the end of your paid period."}
        </p>
      )}

      <div className="mt-8 flex w-full flex-col-reverse items-center justify-center gap-3 sm:flex-row">
        {isConfirmed && (
          <>
            <ButtonLink
              variant="outline"
              className="h-12 w-full rounded-full bg-card text-base sm:w-auto sm:min-w-40"
              to="/"
            >
              Back to home
            </ButtonLink>
            <Button
              className="h-12 w-full rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90 sm:w-auto sm:min-w-52"
              onClick={() => navigate("/dashboard", { replace: true })}
            >
              Go to dashboard <ArrowRight />
            </Button>
          </>
        )}

        {(hasDetailsError || isPaymentPending) && (
          <Button
            className="h-12 w-full rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90 sm:w-auto sm:min-w-52"
            disabled={statusQuery.isFetching}
            onClick={() => void statusQuery.refetch()}
          >
            {statusQuery.isFetching ? (
              <Loader2
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            {statusQuery.isFetching ? "Checking…" : "Check again"}
          </Button>
        )}

        {isPaymentFailed && (
          <Button
            className="h-12 w-full rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90 sm:w-auto sm:min-w-52"
            onClick={() => navigate("/onboarding?step=4")}
          >
            Return to plans
          </Button>
        )}
      </div>
    </div>
  );
}
