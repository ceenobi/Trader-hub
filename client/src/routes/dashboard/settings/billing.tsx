import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ReceiptText } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import Modal from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useCancelSubscription,
  useCreateSubscriptionCardLink,
  useCurrentSubscription,
  useResumeSubscription,
  useStartSubscriptionCheckout,
  useSubscriptionPayments,
  useSubscriptionPlans,
} from "@/features/subscriptions/api";
import { formatDate, formatKobo, formatNaira } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type { BillingPlanId, SubscriptionStatus } from "@/types";

const PLAN_LABELS = {
  monthly: "Monthly",
  "six-months": "6 months",
  annual: "Yearly",
} as const;

const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  none: "No plan",
  pending: "Pending",
  trialing: "Free trial",
  active: "Active",
  past_due: "Payment due",
  non_renewing: "Cancels at period end",
  expired: "Expired",
};

const STATUS_CLASSES: Record<SubscriptionStatus, string> = {
  none: "bg-surface-subtle text-softGray",
  pending: "bg-status-low-bg text-status-low",
  trialing: "bg-brand-soft text-status-healthy",
  active: "bg-status-healthy-bg text-status-healthy",
  past_due: "bg-status-low-bg text-status-low",
  non_renewing: "bg-surface-warm text-warm-ink",
  expired: "bg-status-out-bg text-status-out",
};

const PAYMENT_STATUS_CLASSES: Record<string, string> = {
  succeeded: "bg-status-healthy-bg text-status-healthy",
  pending: "bg-status-low-bg text-status-low",
  failed: "bg-status-out-bg text-status-out",
};

export default function BillingSettings() {
  const subscriptionQuery = useCurrentSubscription();
  const paymentsQuery = useSubscriptionPayments();
  const plansQuery = useSubscriptionPlans();
  const sessionQuery = useQuery(getSessionQuery());
  const cancelSubscription = useCancelSubscription();
  const resumeSubscription = useResumeSubscription();
  const cardLink = useCreateSubscriptionCardLink();
  const startCheckout = useStartSubscriptionCheckout();
  const [searchParams] = useSearchParams();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [changePlanOpen, setChangePlanOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<BillingPlanId | null>(null);

  const subscription = subscriptionQuery.data?.body;
  const payments = paymentsQuery.data?.body ?? [];
  const plans = plansQuery.data?.body ?? [];
  const status = subscription?.status ?? "none";
  const isOwner = sessionQuery.data?.tenantRole === "owner";
  const checkoutReference = searchParams.get("reference");
  const effectiveSelectedPlan =
    selectedPlan ?? subscription?.planId ?? plans[0]?.id ?? null;
  const isTrial = status === "trialing";
  const trialCancelled = isTrial && Boolean(subscription?.cancelledAt);
  // Checkout is only accepted for no plan, an expired plan, or during a trial.
  const canChoosePlan =
    isOwner && (status === "none" || status === "expired" || isTrial);
  const canCancel =
    isOwner &&
    ((isTrial && !trialCancelled) ||
      status === "active" ||
      status === "past_due");
  const canResume = isOwner && status === "non_renewing";
  const canUpdateCard = isOwner && Boolean(subscription?.canUpdateCard);
  const statusLabel = trialCancelled ? "Trial cancelled" : STATUS_LABELS[status];
  const statusClass = trialCancelled
    ? STATUS_CLASSES.non_renewing
    : STATUS_CLASSES[status];
  const accessUntil = isTrial
    ? subscription?.trialEndsAt
    : subscription?.currentPeriodEnd;

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-mainBlack">Your plan</h2>
            <p className="mt-1 text-body text-softGray">
              One subscription covers your whole business.
            </p>
          </div>
          <span
            className={`w-fit rounded-full px-2.5 py-1 text-micro font-medium ${statusClass}`}
          >
            {statusLabel}
          </span>
        </div>

        {subscriptionQuery.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-56 max-w-full" />
            <Skeleton className="h-4 w-32" />
          </div>
        ) : subscriptionQuery.isError ? (
          <p className="text-body text-destructive" role="alert">
            Could not load your subscription.
          </p>
        ) : (
          <dl className="divide-y divide-border-soft text-body">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-softGray">Plan</dt>
              <dd className="font-medium text-mainBlack">
                {subscription?.planId
                  ? PLAN_LABELS[subscription.planId]
                  : "No plan chosen"}
              </dd>
            </div>
            {status === "trialing" && subscription?.trialEndsAt && (
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-softGray">Trial ends</dt>
                <dd className="font-medium text-mainBlack">
                  {formatDate(subscription.trialEndsAt)}
                </dd>
              </div>
            )}
            {subscription?.currentPeriodEnd && (
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-softGray">
                  {status === "non_renewing"
                    ? "Access ends"
                    : subscription.willRenew
                      ? "Renews"
                      : "Paid until"}
                </dt>
                <dd className="font-medium text-mainBlack">
                  {formatDate(subscription.currentPeriodEnd)}
                </dd>
              </div>
            )}
          </dl>
        )}

        {trialCancelled && (
          <p className="rounded-xl bg-surface-warm px-3 py-2 text-body text-warm-ink">
            Your trial is cancelled. You keep access
            {accessUntil ? ` until ${formatDate(accessUntil)}` : " until the trial ends"}{" "}
            and you will not be charged automatically. Choose a plan if you
            want to keep using Ownashop after that.
          </p>
        )}

        {status === "non_renewing" && (
          <p className="rounded-xl bg-surface-warm px-3 py-2 text-body text-warm-ink">
            Your plan will not renew.
            {accessUntil ? ` You keep access until ${formatDate(accessUntil)}.` : ""}{" "}
            You can resume renewal before then, or choose a plan again after it
            ends.
          </p>
        )}

        {status === "past_due" && (
          <p className="rounded-xl bg-status-low-bg px-3 py-2 text-body text-status-low">
            A renewal payment failed. Update your card on Paystack so the
            renewal can go through; we will also email you reminders. If the
            renewal is still not paid, your access will end.
          </p>
        )}

        {checkoutReference && (
          <p className="rounded-xl bg-surface-subtle px-3 py-2 text-body text-softGray">
            If you just paid, your plan updates as soon as Paystack confirms
            it. Refresh in a moment if it has not changed.
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {canChoosePlan && (
            <Button
              className="h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => setChangePlanOpen(true)}
              type="button"
            >
              {isTrial ? "Upgrade to a paid plan" : "Choose a plan"}
            </Button>
          )}
          {canUpdateCard && (
            <Button
              className={
                status === "past_due"
                  ? "h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
                  : "h-11 rounded-full"
              }
              disabled={cardLink.isPending}
              onClick={() =>
                cardLink.mutate(undefined, {
                  onSuccess: (response) =>
                    window.location.assign(response.body.url),
                  onError: (error) => toast.error(error.message),
                })
              }
              type="button"
              variant={status === "past_due" ? "default" : "outline"}
            >
              {cardLink.isPending ? "Opening Paystack…" : "Update card"}
            </Button>
          )}
          {canResume && (
            <Button
              className="h-11 rounded-full text-status-healthy"
              disabled={resumeSubscription.isPending}
              onClick={() =>
                resumeSubscription.mutate(undefined, {
                  onSuccess: (response) => toast.success(response.message),
                  onError: (error) => toast.error(error.message),
                })
              }
              type="button"
              variant="outline"
            >
              {resumeSubscription.isPending ? "Resuming…" : "Resume renewal"}
            </Button>
          )}
          {canCancel && (
            <Button
              className="h-11 rounded-full text-status-out"
              onClick={() => setConfirmCancel(true)}
              type="button"
              variant="outline"
            >
              {isTrial ? "Cancel trial" : "Cancel subscription"}
            </Button>
          )}
        </div>

        {canUpdateCard && (
          <p className="text-micro text-softGray">
            Card details are updated on Paystack’s secure page.
          </p>
        )}

        {isOwner && status === "active" && subscription?.currentPeriodEnd && (
          <p className="text-micro text-softGray">
            Want a different plan? Cancel renewal, then choose a new plan after{" "}
            {formatDate(subscription.currentPeriodEnd)}.
          </p>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
        <div>
          <h2 className="font-semibold text-mainBlack">Billing history</h2>
          <p className="mt-1 text-body text-softGray">
            Every payment made towards your Ownashop subscription.
          </p>
        </div>

        {paymentsQuery.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        ) : paymentsQuery.isError ? (
          <p className="text-body text-destructive" role="alert">
            Could not load your billing history.
          </p>
        ) : payments.length === 0 ? (
          <p className="rounded-2xl bg-surface-subtle p-4 text-body text-softGray">
            No subscription payments yet.
          </p>
        ) : (
          <ul className="divide-y divide-border-soft">
            {payments.map((payment) => (
              <li
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-body"
                key={payment._id}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-mainGreen">
                    <ReceiptText aria-hidden="true" className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium text-mainBlack">
                      {PLAN_LABELS[payment.planId]} plan
                    </span>
                    <span className="block truncate text-micro text-softGray">
                      {payment.reference}
                      {payment.paidAt ? ` · ${formatDate(payment.paidAt)}` : ""}
                    </span>
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-semibold tabular-nums text-mainBlack">
                    {formatKobo(payment.amount)}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-1 text-micro font-medium capitalize ${PAYMENT_STATUS_CLASSES[payment.status] ?? ""}`}
                  >
                    {payment.status}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal
        description="Choose a billing period. You will finish the payment on the secure Paystack checkout."
        isOpen={changePlanOpen}
        setIsOpen={setChangePlanOpen}
        title="Choose a plan"
      >
        <div className="space-y-4 pt-4">
          {plansQuery.isPending ? (
            <div className="space-y-2">
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-full rounded-2xl" />
            </div>
          ) : plansQuery.isError ? (
            <div className="space-y-2">
              <p className="text-body text-destructive" role="alert">
                Could not load the plans.
              </p>
              <Button
                onClick={() => void plansQuery.refetch()}
                size="sm"
                type="button"
                variant="outline"
              >
                Try again
              </Button>
            </div>
          ) : (
            <fieldset className="space-y-2">
              <legend className="sr-only">Billing period</legend>
              {plans.map((plan) => {
                const selected = effectiveSelectedPlan === plan.id;
                const isCurrent = subscription?.planId === plan.id;
                return (
                  <label
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border-2 p-4 transition-colors ${
                      selected
                        ? "border-mainGreen bg-brand-soft dark:bg-mainGreen/10"
                        : "border-border-soft hover:border-mainGreen/50"
                    }`}
                    key={plan.id}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <input
                        checked={selected}
                        className="size-4 shrink-0 accent-mainGreen"
                        name="billing-plan"
                        onChange={() => setSelectedPlan(plan.id)}
                        type="radio"
                        value={plan.id}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium text-mainBlack">
                          {plan.name}
                        </span>
                        <span className="block truncate text-micro text-softGray">
                          {plan.billingPeriod}
                          {plan.savings ? ` · ${plan.savings}` : ""}
                          {isCurrent ? " · current plan" : ""}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-mainBlack">
                      {formatNaira(plan.amount)}
                    </span>
                  </label>
                );
              })}
            </fieldset>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              onClick={() => setChangePlanOpen(false)}
              type="button"
              variant="outline"
            >
              Cancel
            </Button>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={
                !effectiveSelectedPlan ||
                plans.length === 0 ||
                startCheckout.isPending
              }
              onClick={() => {
                if (!effectiveSelectedPlan) return;
                startCheckout.mutate(
                  {
                    planId: effectiveSelectedPlan,
                    returnTo: "/dashboard/settings/billing",
                  },
                  {
                    onSuccess: (response) =>
                      window.location.assign(response.body.authorizationUrl),
                    onError: (error) => toast.error(error.message),
                  },
                );
              }}
              type="button"
            >
              {startCheckout.isPending
                ? "Preparing checkout…"
                : "Continue to checkout"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        description={
          isTrial
            ? "Trial reminders stop and your trial runs until its end date. You will not be charged automatically."
            : "Renewal stops now. You keep access until the end of the period you already paid for. Cancelling does not automatically refund the current period."
        }
        isOpen={confirmCancel}
        setIsOpen={setConfirmCancel}
        title={isTrial ? "Cancel your trial?" : "Cancel your subscription?"}
      >
        <div className="space-y-4 pt-4">
          <p className="flex items-start gap-2 rounded-xl bg-surface-subtle px-3 py-2 text-body text-softGray">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-status-low"
            />
            {accessUntil
              ? `You will keep access until ${formatDate(accessUntil)}.`
              : "You will keep access until the end of the current period."}
          </p>
          {!isTrial && (
            <p className="text-body text-softGray">
              Some cases qualify for a refund under our{" "}
              <Link
                className="font-medium text-mainBlack underline underline-offset-2"
                onClick={() => setConfirmCancel(false)}
                to="/terms"
              >
                refund terms
              </Link>
              .
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              onClick={() => setConfirmCancel(false)}
              type="button"
              variant="outline"
            >
              {isTrial ? "Keep trial" : "Keep subscription"}
            </Button>
            <Button
              className="bg-status-out text-white hover:bg-status-out/90 dark:text-lime-ink"
              disabled={cancelSubscription.isPending}
              onClick={() =>
                cancelSubscription.mutate(undefined, {
                  onSuccess: (response) => {
                    toast.success(response.message);
                    setConfirmCancel(false);
                  },
                  onError: (error) => toast.error(error.message),
                })
              }
              type="button"
            >
              {cancelSubscription.isPending
                ? "Cancelling…"
                : isTrial
                  ? "Cancel trial"
                  : "Cancel subscription"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
