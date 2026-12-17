import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, Loader2 } from "lucide-react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { api } from "@/lib/api";
import { formatDate, formatNaira, queryClient } from "@/lib/utils";
import type {
  BillingPlanId,
  CurrentSubscriptionResponse,
  StartTrialResponse,
  SubscriptionCheckoutResponse,
  SubscriptionCheckoutStatusResponse,
  SubscriptionPlansResponse,
} from "@/types";

type Step4Props = {
  onBack: () => void;
  onFinish: (reference?: string, mode?: "payment" | "trial") => void;
  checkoutReference?: string | null;
  onCheckoutStarted: (reference: string) => void;
};

const MAX_PENDING_POLLS = 60; // 60 * 3s = 3 minutes

export default function Step4({
  onBack,
  onFinish,
  checkoutReference,
  onCheckoutStarted,
}: Step4Props) {
  const [searchParams] = useSearchParams();
  const urlReference =
    searchParams.get("reference") ?? searchParams.get("trxref");
  const reference = urlReference ?? checkoutReference ?? null;
  const [selectedPlan, setSelectedPlan] = useState<BillingPlanId>("monthly");
  const [pollTimeout, setPollTimeout] = useState<{
    reference: string | null;
    timedOut: boolean;
  }>({ reference: null, timedOut: false });
  const completionHandled = useRef(false);

  const plansQuery = useQuery({
    queryKey: ["subscription-plans"],
    queryFn: () =>
      api.get<SubscriptionPlansResponse["body"]>("/subscriptions/plans"),
  });
  const plans = plansQuery.data?.body ?? [];

  const subscriptionQuery = useQuery({
    queryKey: ["subscription-current"],
    queryFn: () =>
      api.get<CurrentSubscriptionResponse["body"]>("/subscriptions/current"),
  });
  const subscription = subscriptionQuery.data?.body;
  const isTrialing = subscription?.status === "trialing";
  const hasPaidPlan = ["active", "non_renewing"].includes(
    subscription?.status ?? "none",
  );

  const trialMutation = useMutation({
    mutationFn: (planId: BillingPlanId) =>
      api.post<StartTrialResponse["body"]>("/subscriptions/trial", { planId }),
    onSuccess: async (response) => {
      toast.success(response.message);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["session"] }),
        queryClient.invalidateQueries({ queryKey: ["subscription-current"] }),
      ]);
      onFinish(undefined, "trial");
    },
    onError: (error) => toast.error(error.message),
  });

  const checkoutMutation = useMutation({
    mutationFn: (planId: BillingPlanId) =>
      api.post<SubscriptionCheckoutResponse["body"]>(
        "/subscriptions/checkout",
        { planId },
      ),
    onSuccess: (response) => {
      if (!response.success) {
        toast.error(response.message);
        return;
      }
      onCheckoutStarted(response.body.reference);
      window.location.assign(response.body.authorizationUrl);
    },
    onError: (error) => toast.error(error.message),
  });

  const statusQuery = useQuery({
    queryKey: ["subscription-checkout", reference],
    queryFn: () => {
      if (!reference) throw new Error("Missing Paystack payment reference.");
      return api.get<SubscriptionCheckoutStatusResponse["body"]>(
        `/subscriptions/checkout/${encodeURIComponent(reference)}`,
      );
    },
    enabled: Boolean(reference),
    refetchInterval: (query) => {
      if (query.state.data?.body.status !== "pending") return false;
      if (query.state.dataUpdateCount >= MAX_PENDING_POLLS) {
        setPollTimeout({ reference, timedOut: true });
        return false;
      }
      return 3_000;
    },
  });

  const checkoutStatus = statusQuery.data?.body.status;
  const pollingTimedOut =
    pollTimeout.reference === reference && pollTimeout.timedOut;

  useEffect(() => {
    const checkout = statusQuery.data?.body;
    if (!checkout || completionHandled.current) return;

    setSelectedPlan(checkout.planId);
    if (checkout.status !== "succeeded") return;

    completionHandled.current = true;
    void queryClient
      .invalidateQueries({ queryKey: ["session"] })
      .then(() => onFinish(reference ?? undefined, "payment"))
      .catch((error: unknown) => {
        completionHandled.current = false;
        toast.error(
          error instanceof Error
            ? error.message
            : "Your payment was confirmed, but onboarding could not finish.",
        );
      });
  }, [onFinish, reference, statusQuery.data]);

  const busy =
    checkoutMutation.isPending ||
    trialMutation.isPending ||
    plans.length === 0 ||
    plansQuery.isLoading ||
    plansQuery.isError ||
    statusQuery.isLoading ||
    checkoutStatus === "pending" ||
    subscriptionQuery.isLoading;

  return (
    <>
      <h1 className="mx-auto w-full max-w-100 text-center text-display leading-tight font-semibold lg:text-display-lg">
        Pick your plan
      </h1>
      <p className="text-center text-base lg:text-lg text-softGray font-medium w-full max-w-120 mx-auto">
        Every plan has every feature. Start with a 7-day free trial — no card,
        no charge today. Pay for longer and your monthly cost drops.
      </p>

      {isTrialing && (
        <p
          className="mt-6 rounded-lg bg-mainGreen/5 p-4 text-body text-mainBlack"
          role="status"
        >
          Your free trial is active until{" "}
          <strong>{formatDate(subscription?.trialEndsAt)}</strong>. Nothing has
          been charged. You can upgrade whenever you like.
        </p>
      )}
      {subscription?.status === "expired" && (
        <p
          className="mt-6 rounded-xl bg-status-low-bg p-4 text-body text-status-low"
          role="status"
        >
          Your free trial has ended. Choose a plan to keep using Ownashop.
        </p>
      )}
      {hasPaidPlan && (
        <p
          className="mt-6 rounded-lg bg-mainGreen/5 p-4 text-body text-mainBlack"
          role="status"
        >
          Your business already has an active plan. No need to choose another
          one.
        </p>
      )}

      <fieldset className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-3">
        <legend className="mb-3 text-base font-semibold md:col-span-3">
          Billing period
        </legend>
        {plans.map((plan) => {
          const selected = selectedPlan === plan.id;

          return (
            <label
              key={plan.id}
              className={`flex min-h-32 flex-row-reverse cursor-pointer justify-between gap-3 rounded-2xl border-2 p-4 transition-colors focus-within:ring-2 focus-within:ring-mainGreen/40 ${
                selected
                  ? "border-mainGreen bg-primary text-primary-foreground"
                  : "border-border bg-card hover:border-mainGreen/50 hover:bg-mainGreen/10"
              } ${checkoutStatus === "pending" ? "cursor-not-allowed opacity-50" : ""}`}
            >
              <input
                type="radio"
                name="subscriptionPlan"
                value={plan.id}
                checked={selected}
                disabled={checkoutStatus === "pending" || hasPaidPlan}
                onChange={() => setSelectedPlan(plan.id)}
                className={`size-5 shrink-0 ${selected ? "accent-white" : "accent-mainGreen"}`}
              />
              <span className="min-w-0">
                <span
                  className={`flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold ${
                    selected ? "text-white" : "text-mainBlack"
                  }`}
                >
                  {plan.name}
                </span>
                <span
                  className={`mt-1 mb-6 block text-body ${
                    selected ? "text-white/80" : "text-softGray"
                  }`}
                >
                  {plan.billingPeriod}
                </span>
                <span
                  className={`text-3xl font-semibold tabular-nums ${
                    selected ? "text-white" : "text-mainBlack"
                  }`}
                >
                  {formatNaira(plan.amount)}
                </span>
                <span
                  className={`text-body ${
                    selected ? "text-white/80" : "text-softGray"
                  }`}
                >
                  {plan.id === "monthly"
                    ? "/ month"
                    : plan.id === "six-months"
                      ? "/ 6 months"
                      : "/ year"}
                </span>
                {plan.savings && (
                  <span
                    className={`rounded-full px-2.5 py-1 text-micro font-semibold ${
                      selected
                        ? "bg-white/20 text-white"
                        : "bg-mainGreen/10 text-mainGreen"
                    }`}
                  >
                    {plan.savings}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
      {plansQuery.isLoading && (
        <p className="mt-4 text-body text-softGray" role="status">
          Loading plans…
        </p>
      )}
      {plansQuery.isError && (
        <p className="mt-4 text-body text-destructive" role="alert">
          We couldn’t load the subscription plans.
          <Button
            type="button"
            variant="link"
            className="ml-1 min-h-11 px-1 text-destructive"
            onClick={() => void plansQuery.refetch()}
          >
            Try again
          </Button>
        </p>
      )}

      <p className="mt-5 text-body leading-6 text-softGray">
        Your trial runs for 7 days. We’ll remind you when it ends, and nothing
        is charged automatically. Your subscription renews at the selected
        interval after you upgrade.
      </p>

      {checkoutStatus === "pending" && !pollingTimedOut && (
        <p
          className="mt-5 rounded-lg bg-mainGreen/5 p-4 text-body text-mainBlack"
          role="status"
          aria-live="polite"
        >
          We’re confirming your payment. Keep this page open.
        </p>
      )}
      {pollingTimedOut && (
        <p className="mt-5 rounded-lg bg-destructive/10 p-4 text-body text-destructive">
          Your payment is still being confirmed. If you were debited, contact
          support with your payment reference before trying again.
        </p>
      )}
      {checkoutStatus === "failed" && (
        <p
          className="mt-5 rounded-lg bg-destructive/10 p-4 text-body text-destructive"
          role="alert"
        >
          We couldn’t confirm that payment. Choose a plan to try again.
        </p>
      )}
      {statusQuery.isError && (
        <p className="mt-5 text-body text-destructive" role="alert">
          We can’t check your payment right now. Try again shortly.
          <Button
            type="button"
            variant="link"
            className="ml-1 min-h-11 px-1 text-destructive"
            onClick={() => void statusQuery.refetch()}
          >
            Check again
          </Button>
        </p>
      )}

      <div className="mt-8 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <Button
          type="button"
          className="h-12 w-full rounded-full bg-card text-base text-mainBlack md:w-36.75"
          variant="outline"
          onClick={onBack}
        >
          Back
        </Button>

        <div className="flex flex-col gap-2 sm:flex-row">
          {!isTrialing && !hasPaidPlan && (
            <Button
              type="button"
              variant="outline"
              className="h-12 w-full rounded-full bg-card text-base text-mainBlack sm:w-auto"
              disabled={busy}
              onClick={() => checkoutMutation.mutate(selectedPlan)}
            >
              Pay now
            </Button>
          )}
          {hasPaidPlan ? (
            <ButtonLink
              className="h-12 w-full rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90 sm:w-auto sm:min-w-56"
              to="/dashboard"
            >
              Go to dashboard <ArrowRight />
            </ButtonLink>
          ) : (
            <Button
              type="button"
              disabled={busy}
              className="h-12 w-full rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90 sm:w-auto sm:min-w-56"
              onClick={() =>
                isTrialing
                  ? checkoutMutation.mutate(selectedPlan)
                  : trialMutation.mutate(selectedPlan)
              }
            >
              {trialMutation.isPending ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : checkoutMutation.isPending ? (
                "Preparing checkout…"
              ) : checkoutStatus === "pending" ? (
                "Confirming payment…"
              ) : isTrialing ? (
                <>
                  Continue to payment <ArrowRight />
                </>
              ) : (
                <>
                  Start 7-day free trial <ArrowRight />
                </>
              )}
              {trialMutation.isPending ? "Starting trial…" : null}
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
