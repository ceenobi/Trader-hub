import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdminSectionCard,
  SubscriptionStatusBadge,
} from "@/features/admin/components";
import SupportActionDialog from "@/features/admin/support-action-dialog";
import { SUBSCRIPTION_STATUS_LABELS } from "@/lib/admin";
import {
  canManageSupportActions,
  isSubscriptionStatusDrifted,
  reconciledSubscriptionStatus,
} from "@/lib/admin-support";
import { formatDate } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type { AdminBusinessDetailBody } from "@/types";

type SubscriptionRepairAction =
  | "reconcile-subscription"
  | "apply-subscription-payment";

const DetailRow = ({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) => (
  <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
    <dt className="shrink-0 text-caption text-muted-foreground">{label}</dt>
    <dd className="min-w-0 text-body font-medium text-foreground sm:text-right">
      {children}
    </dd>
  </div>
);

export default function SubscriptionRepairCard({
  tenantId,
  subscription,
}: {
  tenantId: string;
  subscription: AdminBusinessDetailBody["subscription"];
}) {
  const sessionQuery = useQuery(getSessionQuery());
  const canManage = canManageSupportActions(sessionQuery.data ?? null);
  const [activeAction, setActiveAction] =
    useState<SubscriptionRepairAction | null>(null);

  if (!subscription) {
    return (
      <AdminSectionCard
        description="Repairs use stored local records only. No provider API is called."
        title="Subscription repair"
      >
        <p className="text-body text-muted-foreground">
          No subscription record exists for this business, so there is nothing
          to reconcile or re-apply.
        </p>
      </AdminSectionCard>
    );
  }

  const drifted = isSubscriptionStatusDrifted(subscription);
  const targetStatus = reconciledSubscriptionStatus(subscription);
  const trialLabel =
    subscription.trialStartedAt || subscription.trialEndsAt
      ? `${subscription.trialStartedAt ? formatDate(subscription.trialStartedAt) : "—"} to ${subscription.trialEndsAt ? formatDate(subscription.trialEndsAt) : "—"}`
      : "No trial";

  return (
    <AdminSectionCard
      action={<SubscriptionStatusBadge status={subscription.status} />}
      description="Reconcile from local dates or re-apply the latest succeeded local payment. No provider API is called and nothing is charged."
      title="Subscription repair"
    >
      <dl className="divide-y divide-border-soft">
        <DetailRow label="Status">
          {SUBSCRIPTION_STATUS_LABELS[subscription.status]}
        </DetailRow>
        <DetailRow label="Current period end">
          {subscription.currentPeriodEnd
            ? formatDate(subscription.currentPeriodEnd)
            : "—"}
        </DetailRow>
        <DetailRow label="Trial">{trialLabel}</DetailRow>
        <DetailRow label="Will renew">
          {subscription.willRenew ? "Yes" : "No"}
        </DetailRow>
      </dl>

      {drifted && (
        <div
          className="mt-3 flex items-start gap-2 rounded-xl border border-status-low/30 bg-status-low-bg p-3 text-caption leading-5 text-status-low"
          role="status"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>
            Local dates disagree with this status.{" "}
            {targetStatus
              ? `Reconciling would move it to ${SUBSCRIPTION_STATUS_LABELS[targetStatus]}.`
              : "Reconciling would repair the missing trial end date."}
          </p>
        </div>
      )}

      {canManage ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button
            className="h-11 w-full rounded-full sm:w-auto"
            onClick={() => setActiveAction("reconcile-subscription")}
            type="button"
            variant="outline"
          >
            <Wrench aria-hidden="true" />
            Reconcile status with dates
          </Button>
          <Button
            className="h-11 w-full rounded-full sm:w-auto"
            onClick={() => setActiveAction("apply-subscription-payment")}
            type="button"
            variant="outline"
          >
            <Wrench aria-hidden="true" />
            Re-apply latest payment
          </Button>
        </div>
      ) : (
        <p className="mt-4 text-caption text-muted-foreground">
          Only a super admin can repair subscription state.
        </p>
      )}

      {canManage && activeAction === "reconcile-subscription" && (
        <SupportActionDialog
          context={
            <>
              <p>
                Current status:{" "}
                {SUBSCRIPTION_STATUS_LABELS[subscription.status]}. Period end:{" "}
                {subscription.currentPeriodEnd
                  ? formatDate(subscription.currentPeriodEnd)
                  : "—"}
                . Trial: {trialLabel}.
              </p>
              <p className="mt-1">
                Status is derived from these stored dates only.
              </p>
            </>
          }
          key={activeAction}
          onClose={() => setActiveAction(null)}
          target={{ action: "reconcile-subscription", tenantId }}
        />
      )}

      {canManage && activeAction === "apply-subscription-payment" && (
        <SupportActionDialog
          context={
            <>
              <p>
                Current status:{" "}
                {SUBSCRIPTION_STATUS_LABELS[subscription.status]}.
              </p>
              <p className="mt-1">
                Uses the latest succeeded local payment whose period still
                covers today. Paystack is not contacted.
              </p>
            </>
          }
          key={activeAction}
          onClose={() => setActiveAction(null)}
          target={{ action: "apply-subscription-payment", tenantId }}
        />
      )}
    </AdminSectionCard>
  );
}
