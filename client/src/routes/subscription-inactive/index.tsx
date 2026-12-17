import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Lock } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { api } from "@/lib/api";
import { formatDate, formatNaira } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type {
  CurrentSubscriptionResponse,
  SubscriptionPlansResponse,
} from "@/types";

const PLAN_LABELS = {
  monthly: "Monthly",
  "six-months": "6-month",
  annual: "Yearly",
} as const;

const STILL_AVAILABLE = [
  "View stock, invoices, and customers",
  "Get paid on invoices already sent",
];

const PAUSED_UNTIL_RENEW = [
  "New invoice",
  "Adding or moving stock",
  "Low-stock SMS alerts",
];

export default function SubscriptionInactivePage() {
  const sessionQuery = useQuery(getSessionQuery());
  const isOnboarded = sessionQuery.data?.isOnboarded ?? false;

  const subscriptionQuery = useQuery({
    queryKey: ["subscription-current"],
    queryFn: () =>
      api.get<CurrentSubscriptionResponse["body"]>("/subscriptions/current"),
  });
  const plansQuery = useQuery({
    queryKey: ["subscription-plans"],
    queryFn: () =>
      api.get<SubscriptionPlansResponse["body"]>("/subscriptions/plans"),
  });

  const subscription = subscriptionQuery.data?.body;
  const plans = plansQuery.data?.body ?? [];
  const lowestPrice = plans.length
    ? Math.min(...plans.map((plan) => plan.amount))
    : undefined;
  const endDate = subscription?.currentPeriodEnd ?? subscription?.trialEndsAt;
  const planLabel = subscription?.planId
    ? `${PLAN_LABELS[subscription.planId]} plan`
    : "Your plan";

  const recordsAction = isOnboarded
    ? { href: "/dashboard", label: "View my records" }
    : { href: "/onboarding", label: "Continue setup" };
  const renewHref = isOnboarded
    ? "/dashboard/settings/billing"
    : "/onboarding?step=4";

  return (
    <div className="min-h-screen bg-card">
      <div className="container mx-auto max-w-5xl px-4 py-8 sm:py-12">
        <section className="relative overflow-hidden rounded-2xl bg-surface-warm px-5 py-8 sm:px-8 sm:py-10 lg:px-10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 hidden w-1/2 lg:block"
          >
            <img
              src="/subscription/plan-ended-vector-2.svg"
              alt=""
              className="absolute right-0 bottom-0 h-44 w-auto"
            />
            <img
              src="/subscription/plan-ended-vector-14.svg"
              alt=""
              className="absolute right-4 bottom-2 h-24 w-auto"
            />
            <img
              src="/subscription/plan-ended-illustration.png"
              alt=""
              className="absolute top-6 right-8 w-64"
            />
          </div>

          <div className="relative max-w-xl">
            <div className="flex size-12 items-center justify-center rounded-xl bg-card shadow-sm">
              <Lock aria-hidden="true" className="size-6 text-mainGreen" />
            </div>

            <h1 className="mt-6 font-heading text-display font-semibold text-mainBlack lg:text-display-lg">
              Your plan has ended
            </h1>
            <p className="mt-3 text-body-lg text-softGray">
              {endDate
                ? `${planLabel} ended on ${formatDate(endDate)}. `
                : `${planLabel} has ended. `}
              Your records are safe. Renew now to keep selling without
              interruptions.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <ButtonLink
                variant="outline"
                to={recordsAction.href}
                className="h-12 rounded-full border-mainGreen px-6 text-body-lg font-semibold text-mainGreen hover:bg-card"
              >
                {recordsAction.label}
              </ButtonLink>
              <ButtonLink
                to={renewHref}
                className="h-12 rounded-full bg-primary px-6 text-body-lg font-semibold text-primary-foreground hover:bg-primary/90"
              >
                {lowestPrice !== undefined
                  ? `Renew from ${formatNaira(lowestPrice)}`
                  : "Renew plan"}
                <ArrowRight aria-hidden="true" className="size-5" />
              </ButtonLink>
            </div>
          </div>

          <img
            src="/subscription/plan-ended-illustration.png"
            alt=""
            className="mx-auto mt-8 w-52 lg:hidden"
          />
        </section>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl bg-brand-soft p-5 sm:p-6">
            <h2 className="font-heading text-heading font-semibold text-mainGreen">
              You can still
            </h2>
            <ul className="mt-3 space-y-3">
              {STILL_AVAILABLE.map((item) => (
                <li key={item} className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check aria-hidden="true" className="size-5" />
                  </span>
                  <span className="text-body-lg font-semibold text-mainBlack">
                    {item}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl bg-surface-subtle p-5 sm:p-6">
            <h2 className="font-heading text-heading font-medium text-mainBlack">
              Paused until renew
            </h2>
            <ul className="mt-3 space-y-1.5">
              {PAUSED_UNTIL_RENEW.map((item) => (
                <li key={item} className="flex items-center gap-3">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-border-soft text-softGray">
                    <Lock aria-hidden="true" className="size-5" />
                  </span>
                  <span className="text-body-lg font-semibold text-softGray">
                    {item}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
