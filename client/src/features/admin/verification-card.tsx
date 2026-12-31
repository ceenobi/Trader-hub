import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { ButtonLink } from "@/components/ui/button-link";
import { Button } from "@/components/ui/button";
import { AdminSectionCard } from "@/features/admin/components";
import VerificationReviewDialog, {
  type ReviewableVerification,
} from "@/features/admin/verification-review-dialog";
import VerificationStatusBadge from "@/features/kyc/status-badge";
import { canReviewVerifications } from "@/lib/admin";
import {
  VERIFICATION_FAILURE_REASON_LABELS,
  VERIFICATION_ID_LABELS,
} from "@/lib/kyc";
import { formatDateTime, formatKobo } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type {
  AdminBusinessDetailBody,
  AdminVerificationReviewAction,
} from "@/types";

type VerificationData = AdminBusinessDetailBody["verification"];

const DetailRow = ({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) => (
  <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
    <dt className="shrink-0 text-caption font-medium text-muted-foreground">
      {label}
    </dt>
    <dd className="min-w-0 break-words text-body text-foreground sm:text-right">
      {children}
    </dd>
  </div>
);

/**
 * Read-only verification summary for a business, with review actions for
 * manual-review submissions. Both staff roles may approve or reject.
 */
export default function VerificationCard({
  tenantId,
  businessName,
  verification,
}: {
  tenantId: string;
  businessName: string;
  verification: VerificationData;
}) {
  const sessionQuery = useQuery(getSessionQuery());
  const canReview = canReviewVerifications(sessionQuery.data ?? null);
  const [review, setReview] = useState<{
    action: AdminVerificationReviewAction;
    submission: ReviewableVerification;
  } | null>(null);

  const latest = verification.latestSubmission;
  const reviewable: ReviewableVerification | null =
    latest && latest.status === "manual_review"
      ? {
          id: latest.id,
          tenantId,
          businessName,
          idType: latest.idType,
          idLast4: latest.idLast4,
          status: latest.status,
        }
      : null;

  const nearLimit =
    verification.tier === 0 &&
    !verification.capped &&
    verification.onlineCollectionsKobo >= verification.warningThresholdKobo;

  return (
    <AdminSectionCard
      action={
        <ButtonLink
          className="h-11 rounded-full"
          to="/admin/verifications?status=manual_review"
          variant="outline"
        >
          Review queue
        </ButtonLink>
      }
      description="Tier 1 identity verification status and online-collections threshold. Raw BVN/NIN numbers are never stored or shown."
      title="Identity verification"
    >
      <dl className="divide-y divide-border-soft">
        <DetailRow label="Tier">
          {verification.tier === 1 ? (
            <span className="inline-flex rounded-full bg-status-healthy-bg px-2.5 py-1 text-micro font-semibold text-status-healthy">
              Tier 1 verified
            </span>
          ) : (
            <span className="inline-flex rounded-full bg-surface-subtle px-2.5 py-1 text-micro font-semibold text-muted-foreground">
              Tier 0 unverified
            </span>
          )}
        </DetailRow>
        <DetailRow label="Online collections">
          <span className="tabular-nums">
            {formatKobo(verification.onlineCollectionsKobo)} of{" "}
            {formatKobo(verification.tier1ThresholdKobo)}
          </span>
        </DetailRow>
        <DetailRow label="Online checkout">
          {verification.tier === 1 ? (
            "Open — cap lifted"
          ) : verification.capped ? (
            <span className="font-medium text-status-out">
              Paused at limit — bank transfer only
            </span>
          ) : nearLimit ? (
            <span className="font-medium text-status-low">
              Open — over 80% warning sent
            </span>
          ) : (
            "Open"
          )}
        </DetailRow>
      </dl>

      <div className="mt-5 border-t border-border-soft pt-5">
        <h3 className="font-heading text-body font-bold tracking-tight text-foreground">
          Latest submission
        </h3>
        {latest ? (
          <>
            <dl className="mt-1 divide-y divide-border-soft">
              <DetailRow label="Status">
                <VerificationStatusBadge status={latest.status} />
              </DetailRow>
              <DetailRow label="ID">
                {VERIFICATION_ID_LABELS[latest.idType]} ending{" "}
                {latest.idLast4}
              </DetailRow>
              <DetailRow label="Submitted">
                {formatDateTime(latest.submittedAt)}
              </DetailRow>
              {latest.failureReason && (
                <DetailRow label="Provider reason">
                  {VERIFICATION_FAILURE_REASON_LABELS[latest.failureReason]}
                </DetailRow>
              )}
              {latest.providerReference && (
                <DetailRow label="Provider reference">
                  <span className="break-all font-mono text-caption">
                    {latest.providerReference}
                  </span>
                </DetailRow>
              )}
              {latest.reviewedAt && (
                <DetailRow label="Reviewed">
                  {formatDateTime(latest.reviewedAt)}
                  {latest.reviewerRole
                    ? ` · ${latest.reviewerRole === "admin" ? "Admin" : "Super admin"}`
                    : ""}
                </DetailRow>
              )}
              {latest.reviewReason && (
                <DetailRow label="Review note">
                  {latest.reviewReason}
                </DetailRow>
              )}
            </dl>

            {reviewable && (
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                {canReview ? (
                  <>
                    <Button
                      className="h-11 rounded-full"
                      onClick={() =>
                        setReview({ action: "approve", submission: reviewable })
                      }
                      type="button"
                    >
                      Approve verification
                    </Button>
                    <Button
                      className="h-11 rounded-full"
                      onClick={() =>
                        setReview({ action: "reject", submission: reviewable })
                      }
                      type="button"
                      variant="outline"
                    >
                      Reject verification
                    </Button>
                  </>
                ) : (
                  <p className="text-caption text-muted-foreground">
                    Only platform staff can review verification submissions.
                  </p>
                )}
              </div>
            )}
          </>
        ) : (
          <p className="mt-2 text-body text-muted-foreground">
            No verification submission has been made for this business.
          </p>
        )}
      </div>

      {review && (
        <VerificationReviewDialog
          action={review.action}
          onClose={() => setReview(null)}
          submission={review.submission}
        />
      )}

      <p className="mt-4 text-caption text-muted-foreground">
        <Link
          className="font-medium text-mainGreen underline underline-offset-2"
          to={`/admin/audit?tenantId=${encodeURIComponent(tenantId)}`}
        >
          View this business’s audit history
        </Link>
      </p>
    </AdminSectionCard>
  );
}
