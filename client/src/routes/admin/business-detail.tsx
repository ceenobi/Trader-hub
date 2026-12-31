import { Link, useParams } from "react-router";
import {
  ArrowLeft,
  Building2,
  Clock,
  Mail,
  Package,
  ReceiptText,
  Store,
  Users,
} from "lucide-react";
import StatBlock from "@/components/ui/stat-block";
import { ButtonLink } from "@/components/ui/button-link";
import {
  AdminActorLine,
  AdminErrorState,
  AdminPageHeader,
  AdminPageSkeleton,
  AdminRefreshButton,
  AdminSectionCard,
  BusinessStandingBadge,
  FlagBadge,
  PaymentStatusBadge,
  StatusFlag,
  SubscriptionStatusBadge,
} from "@/features/admin/components";
import { useAdminBusinessDetail, useAdminQueryGuard } from "@/features/admin/api";
import BusinessControlsCard from "@/features/admin/business-controls";
import SubscriptionRepairCard from "@/features/admin/subscription-repair";
import VerificationCard from "@/features/admin/verification-card";
import {
  AUDIT_ROLE_LABELS,
  PLAN_LABELS,
  TENANT_ID_PATTERN,
  getErrorMessage,
} from "@/lib/admin";
import { formatDate, formatDateTime, formatKobo } from "@/lib/utils";
import type { AdminBusinessDetailBody } from "@/types";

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

function StandingDetails({ data }: { data: AdminBusinessDetailBody }) {
  const business = data.business;
  const isSuspended = Boolean(business.suspendedAt);
  const isPaymentsPaused = Boolean(business.paymentsSuspendedAt);

  if (!isSuspended && !isPaymentsPaused) {
    return (
      <DetailRow label="Standing">
        Active businesses can sign in, trade and accept online payments.
      </DetailRow>
    );
  }

  return (
    <>
      {isSuspended && (
        <>
          <DetailRow label="Suspended at">
            {business.suspendedAt
              ? formatDateTime(business.suspendedAt)
              : "—"}
          </DetailRow>
          <DetailRow label="Suspension reason">
            {business.suspendedReason || "No reason recorded"}
          </DetailRow>
          <DetailRow label="Suspended by">
            {business.suspendedBy?.name ?? "Unknown staff member"}
          </DetailRow>
        </>
      )}
      {isPaymentsPaused && (
        <>
          <DetailRow label="Payments paused at">
            {business.paymentsSuspendedAt
              ? formatDateTime(business.paymentsSuspendedAt)
              : "—"}
          </DetailRow>
          <DetailRow label="Payments pause reason">
            {business.paymentsSuspendedReason || "No reason recorded"}
          </DetailRow>
        </>
      )}
    </>
  );
}

export default function AdminBusinessDetailPage() {
  const { tenantId = "" } = useParams();
  const detailQuery = useAdminBusinessDetail(tenantId);
  useAdminQueryGuard(detailQuery.error);
  const data = detailQuery.data;
  const validId = TENANT_ID_PATTERN.test(tenantId);

  const backLink = (
    <Link
      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-caption font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      to="/admin/businesses"
    >
      <ArrowLeft aria-hidden="true" className="size-3.5" />
      Back to businesses
    </Link>
  );

  if (!validId) {
    return (
      <div className="space-y-6">
        {backLink}
        <AdminErrorState
          message="The business identifier in this link is not valid. Choose a business from the directory."
          title="Business not found"
        />
      </div>
    );
  }

  const header = (
    <div className="space-y-4">
      {backLink}
      <AdminPageHeader
        actions={
          <>
            <ButtonLink
              className="h-11 rounded-full"
              to={`/admin/audit?tenantId=${encodeURIComponent(tenantId)}`}
              variant="outline"
            >
              Full audit history
            </ButtonLink>
            <AdminRefreshButton
              loading={detailQuery.isFetching}
              onClick={() => void detailQuery.refetch()}
            />
          </>
        }
        description={
          data
            ? `Business ${data.business.id} · created ${formatDate(data.business.createdAt)}`
            : "Business profile, ownership, subscription, usage counts and recent activity."
        }
        title={data?.business.name ?? "Business detail"}
      />
    </div>
  );

  if (detailQuery.isPending) {
    return (
      <div className="space-y-6">
        {header}
        <AdminPageSkeleton />
      </div>
    );
  }

  if (detailQuery.isError && !data) {
    return (
      <div className="space-y-6">
        {header}
        <AdminErrorState
          message={getErrorMessage(
            detailQuery.error,
            "The business could not be loaded.",
          )}
          onRetry={() => void detailQuery.refetch()}
          title="Could not load business"
        />
      </div>
    );
  }

  if (!data) return null;

  const {
    business,
    owner,
    team,
    subscription,
    counts,
    recentPayments,
    recentActivity,
    verification,
  } = data;

  return (
    <div className="space-y-6">
      {header}

      <section
        aria-label="Usage counts"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5"
      >
        <StatBlock
          hint={`${counts.stores.total} total location${counts.stores.total === 1 ? "" : "s"}`}
          icon={Store}
          label="Active stores"
          value={counts.stores.active}
        />
        <StatBlock
          hint="Catalogue products on record"
          icon={Package}
          label="Products"
          value={counts.products}
        />
        <StatBlock
          hint="Customers in the ledger"
          icon={Users}
          label="Customers"
          value={counts.customers}
        />
        <StatBlock
          hint="Invoices issued"
          icon={ReceiptText}
          label="Invoices"
          value={counts.invoices}
        />
        <StatBlock
          hint="Payments awaiting confirmation"
          icon={Clock}
          label="Pending payments"
          tone={counts.pendingPayments > 0 ? "low" : "neutral"}
          value={counts.pendingPayments}
        />
      </section>

      <BusinessControlsCard business={business} />

      <VerificationCard
        businessName={business.name}
        tenantId={tenantId}
        verification={verification}
      />

      <SubscriptionRepairCard subscription={subscription} tenantId={tenantId} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <AdminSectionCard
          action={<BusinessStandingBadge status={business.status} />}
          description="Account access is separate from online-payments pause."
          title="Business profile"
        >
          <dl className="divide-y divide-border-soft">
            <StandingDetails data={data} />
            <DetailRow label="Account active">
              <StatusFlag
                notOkLabel="Inactive"
                ok={business.isActive}
                okLabel="Active"
              />
            </DetailRow>
            <DetailRow label="AI order assistant">
              <FlagBadge
                active={business.aiEnabled}
                activeLabel="Enabled"
                inactiveLabel="Off"
              />
            </DetailRow>
            <DetailRow label="Lost chargebacks">
              {business.lostChargebackCount}
            </DetailRow>
            <DetailRow label="Created">{formatDateTime(business.createdAt)}</DetailRow>
            <DetailRow label="Last updated">
              {formatDateTime(business.updatedAt)}
            </DetailRow>
          </dl>
        </AdminSectionCard>

        <div className="space-y-5">
          <AdminSectionCard
            action={<Mail aria-hidden="true" className="size-4 text-muted-foreground" />}
            description="Primary trader account tied to this business."
            title="Owner"
          >
            {owner ? (
              <dl className="divide-y divide-border-soft">
                <DetailRow label="Name">{owner.name}</DetailRow>
                <DetailRow label="Email">
                  <span className="break-all">{owner.email}</span>
                </DetailRow>
                <DetailRow label="Phone">{owner.phone || "Not provided"}</DetailRow>
                <DetailRow label="Verification">
                  <FlagBadge
                    active={owner.emailVerified}
                    activeLabel="Email verified"
                    inactiveLabel="Email unverified"
                  />
                </DetailRow>
                <DetailRow label="Owner account">
                  <FlagBadge
                    active={owner.isSuspended}
                    activeLabel="Suspended"
                    activeTone="out"
                    inactiveLabel="Active"
                  />
                </DetailRow>
                <DetailRow label="Owner 2FA">
                  <FlagBadge
                    active={owner.twoFactorEnabled}
                    activeLabel="On"
                    inactiveLabel="Off"
                  />
                </DetailRow>
                <DetailRow label="Last login">
                  {owner.lastLoginAt ? formatDateTime(owner.lastLoginAt) : "Never"}
                </DetailRow>
                <DetailRow label="Joined">
                  {formatDate(owner.createdAt)}
                </DetailRow>
              </dl>
            ) : (
              <p className="text-body text-muted-foreground">
                No owner account is linked to this business.
              </p>
            )}
          </AdminSectionCard>

          <AdminSectionCard
            action={
              subscription ? (
                <SubscriptionStatusBadge status={subscription.status} />
              ) : undefined
            }
            description="Provider references are shown only as present or absent."
            title="Subscription"
          >
            {subscription ? (
              <dl className="divide-y divide-border-soft">
                <DetailRow label="Plan">
                  {PLAN_LABELS[subscription.planId] ?? subscription.planId}
                </DetailRow>
                <DetailRow label="Provider">{subscription.provider}</DetailRow>
                <DetailRow label="Current period end">
                  {subscription.currentPeriodEnd
                    ? formatDate(subscription.currentPeriodEnd)
                    : "—"}
                </DetailRow>
                <DetailRow label="Trial">
                  {subscription.trialStartedAt || subscription.trialEndsAt
                    ? `${subscription.trialStartedAt ? formatDate(subscription.trialStartedAt) : "—"} to ${subscription.trialEndsAt ? formatDate(subscription.trialEndsAt) : "—"}`
                    : "No trial"}
                </DetailRow>
                <DetailRow label="Will renew">
                  <FlagBadge
                    active={subscription.willRenew}
                    activeLabel="Yes"
                    inactiveLabel="No"
                    activeTone="healthy"
                  />
                </DetailRow>
                <DetailRow label="Cancelled at">
                  {subscription.cancelledAt
                    ? formatDateTime(subscription.cancelledAt)
                    : "Not cancelled"}
                </DetailRow>
                <DetailRow label="Provider subscription code">
                  <FlagBadge
                    active={subscription.providerSubscriptionCodePresent}
                    activeLabel="On file"
                    inactiveLabel="Not on file"
                  />
                </DetailRow>
                <DetailRow label="Provider customer code">
                  <FlagBadge
                    active={subscription.providerCustomerCodePresent}
                    activeLabel="On file"
                    inactiveLabel="Not on file"
                  />
                </DetailRow>
              </dl>
            ) : (
              <p className="text-body text-muted-foreground">
                No subscription record exists for this business.
              </p>
            )}
          </AdminSectionCard>
        </div>
      </div>

      <AdminSectionCard
        description={`${team.length} team ${team.length === 1 ? "record" : "records"} linked to this business.`}
        title="Team"
      >
        {team.length === 0 ? (
          <p className="text-body text-muted-foreground">
            No team members have been added to this business.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left">
              <thead>
                <tr className="border-b border-border-soft text-micro font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  <th className="py-2 pr-4 font-semibold">Member</th>
                  <th className="py-2 pr-4 font-semibold">Role</th>
                  <th className="py-2 pr-4 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-soft">
                {team.map((member) => (
                  <tr key={member.id}>
                    <td className="py-3 pr-4">
                      <p className="text-body font-medium text-foreground">
                        {member.name}
                      </p>
                      <p className="text-caption text-muted-foreground">
                        {member.email || "No email"}
                      </p>
                    </td>
                    <td className="py-3 pr-4 text-body text-foreground">
                      {AUDIT_ROLE_LABELS[member.role] ?? member.role}
                    </td>
                    <td className="py-3 pr-4">
                      <span className="rounded-full bg-surface-subtle px-2.5 py-1 text-micro font-semibold capitalize text-muted-foreground">
                        {member.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-3 text-caption text-muted-foreground">
                      {formatDate(member.joinedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminSectionCard>

      <AdminSectionCard
        description="Up to 10 most recent subscription billing rows."
        title="Recent billing payments"
      >
        {recentPayments.length === 0 ? (
          <p className="text-body text-muted-foreground">
            No subscription payments recorded yet.
          </p>
        ) : (
          <ul className="divide-y divide-border-soft">
            {recentPayments.map((payment) => (
              <li
                className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                key={payment.id}
              >
                <div className="min-w-0">
                  <p className="break-all text-body font-medium text-foreground">
                    {payment.reference}
                  </p>
                  <p className="text-caption text-muted-foreground">
                    {PLAN_LABELS[payment.planId] ?? payment.planId} ·{" "}
                    {formatKobo(payment.amount)} {payment.currency}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <PaymentStatusBadge status={payment.status} />
                  <span className="text-caption text-muted-foreground">
                    {payment.paidAt
                      ? `Paid ${formatDate(payment.paidAt)}`
                      : `Created ${formatDate(payment.createdAt)}`}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdminSectionCard>

      <AdminSectionCard
        action={
          <ButtonLink
            className="h-11 rounded-full"
            to={`/admin/audit?tenantId=${encodeURIComponent(tenantId)}`}
            variant="outline"
          >
            View full history
          </ButtonLink>
        }
        description="The latest actions recorded in this business's audit trail."
        title="Recent activity"
      >
        {recentActivity.length === 0 ? (
          <p className="text-body text-muted-foreground">
            Nothing has been recorded for this business yet.
          </p>
        ) : (
          <ul className="divide-y divide-border-soft">
            {recentActivity.map((item) => (
              <li
                className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                key={item.id}
              >
                <div className="min-w-0">
                  <p className="text-body font-medium text-foreground">
                    {item.summary}
                  </p>
                  <AdminActorLine item={item} />
                  <p className="mt-0.5 font-mono text-micro text-muted-foreground">
                    {item.action}
                  </p>
                </div>
                <span className="shrink-0 text-caption text-muted-foreground sm:text-right">
                  {formatDateTime(item.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </AdminSectionCard>

      <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
        <Building2 aria-hidden="true" className="size-3.5" />
        Views and business-control changes are recorded in the admin audit
        trail.
      </p>
    </div>
  );
}
