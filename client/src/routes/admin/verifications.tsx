import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  AdminErrorState,
  AdminPageHeader,
  AdminRefreshButton,
  AdminSectionCard,
  AdminTableSkeleton,
} from "@/features/admin/components";
import {
  useAdminQueryGuard,
  useAdminVerifications,
} from "@/features/admin/api";
import VerificationReviewDialog, {
  type ReviewableVerification,
} from "@/features/admin/verification-review-dialog";
import VerificationStatusBadge from "@/features/kyc/status-badge";
import {
  canReviewVerifications,
  getErrorMessage,
  parseVerificationFilters,
} from "@/lib/admin";
import {
  ADMIN_VERIFICATION_FILTER_LABELS,
  ADMIN_VERIFICATION_STATUS_FILTERS,
  VERIFICATION_FAILURE_REASON_LABELS,
  VERIFICATION_ID_LABELS,
} from "@/lib/kyc";
import { formatDateTime } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type {
  AdminVerificationItem,
  AdminVerificationReviewAction,
  AdminVerificationStatusFilter,
} from "@/types";

const STATUS_OPTIONS = ADMIN_VERIFICATION_STATUS_FILTERS.map((status) => ({
  value: status,
  label: ADMIN_VERIFICATION_FILTER_LABELS[status],
}));

function reasonText(item: AdminVerificationItem): string | null {
  if (item.reviewReason) return item.reviewReason;
  if (item.failureReason) {
    return VERIFICATION_FAILURE_REASON_LABELS[item.failureReason];
  }
  return null;
}

function VerificationCard({
  item,
  canReview,
  onReview,
}: {
  item: AdminVerificationItem;
  canReview: boolean;
  onReview: (
    item: AdminVerificationItem,
    action: AdminVerificationReviewAction,
  ) => void;
}) {
  const reason = reasonText(item);
  return (
    <article className="space-y-3 rounded-2xl border border-border-soft bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            className="block truncate font-medium text-mainGreen underline-offset-2 hover:underline"
            to={`/admin/businesses/${encodeURIComponent(item.tenantId)}`}
          >
            {item.businessName}
          </Link>
          <p className="truncate text-caption text-muted-foreground">
            {item.ownerName ? `${item.ownerName} · ` : ""}
            {item.ownerEmail || "No owner email"}
          </p>
        </div>
        <VerificationStatusBadge status={item.status} />
      </div>

      <dl className="space-y-1 text-caption text-muted-foreground">
        <div className="flex justify-between gap-3">
          <dt>ID</dt>
          <dd className="text-foreground">
            {VERIFICATION_ID_LABELS[item.idType]} ending {item.idLast4}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Submitted</dt>
          <dd className="text-foreground">{formatDateTime(item.submittedAt)}</dd>
        </div>
        {reason && (
          <div className="flex justify-between gap-3">
            <dt>Reason</dt>
            <dd className="break-words text-right text-foreground">
              {reason}
            </dd>
          </div>
        )}
        {item.reviewedAt && (
          <div className="flex justify-between gap-3">
            <dt>Reviewed</dt>
            <dd className="text-right text-foreground">
              {formatDateTime(item.reviewedAt)}
              {item.reviewerRole
                ? ` · ${item.reviewerRole === "admin" ? "Admin" : "Super admin"}`
                : ""}
            </dd>
          </div>
        )}
        {item.providerReference && (
          <div className="flex justify-between gap-3">
            <dt>Provider ref</dt>
            <dd className="break-all text-right font-mono text-micro text-foreground">
              {item.providerReference}
            </dd>
          </div>
        )}
      </dl>

      {item.status === "manual_review" &&
        (canReview ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              className="h-11 flex-1 rounded-full"
              onClick={() => onReview(item, "approve")}
              type="button"
            >
              <CheckCircle2 aria-hidden="true" />
              Approve
            </Button>
            <Button
              className="h-11 flex-1 rounded-full"
              onClick={() => onReview(item, "reject")}
              type="button"
              variant="outline"
            >
              <XCircle aria-hidden="true" />
              Reject
            </Button>
          </div>
        ) : (
          <p className="text-caption text-muted-foreground">
            Only platform staff can review submissions.
          </p>
        ))}
    </article>
  );
}

export default function AdminVerificationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = parseVerificationFilters(searchParams);
  const verificationsQuery = useAdminVerifications(filters);
  const sessionQuery = useQuery(getSessionQuery());
  const canReview = canReviewVerifications(sessionQuery.data ?? null);
  useAdminQueryGuard(verificationsQuery.error);

  const [review, setReview] = useState<{
    item: AdminVerificationItem;
    action: AdminVerificationReviewAction;
  } | null>(null);

  const setStatus = (status: AdminVerificationStatusFilter) => {
    const next = new URLSearchParams(searchParams);
    if (status === "manual_review") next.delete("status");
    else next.set("status", status);
    next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const setPage = (page: number) => {
    const next = new URLSearchParams(searchParams);
    if (page <= 1) next.delete("page");
    else next.set("page", String(page));
    setSearchParams(next, { replace: true });
  };

  const data = verificationsQuery.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.limit));
  const from = total === 0 ? 0 : (filters.page - 1) * filters.limit + 1;
  const to = Math.min(total, filters.page * filters.limit);

  const reviewSubmission: ReviewableVerification | null = review
    ? {
        id: review.item.id,
        tenantId: review.item.tenantId,
        businessName: review.item.businessName,
        idType: review.item.idType,
        idLast4: review.item.idLast4,
        status: review.item.status,
      }
    : null;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        actions={
          <AdminRefreshButton
            loading={verificationsQuery.isFetching}
            onClick={() => void verificationsQuery.refetch()}
          />
        }
        description="Tier 1 identity verification submissions. Manual-review cases can be approved or rejected by both admin and super admin; every view and decision is recorded in the audit trail. Raw BVN/NIN numbers are never shown."
        title="Verifications"
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="overflow-x-auto">
          <SegmentedControl
            label="Verification status"
            onChange={setStatus}
            options={STATUS_OPTIONS}
            value={filters.status}
          />
        </div>
        {data && (
          <p className="shrink-0 text-caption text-muted-foreground">
            {total === 0
              ? "No submissions"
              : `Showing ${from}–${to} of ${total}`}
          </p>
        )}
      </div>

      {verificationsQuery.isPending ? (
        <AdminTableSkeleton label="Loading verification submissions" />
      ) : verificationsQuery.isError && !data ? (
        <AdminErrorState
          message={getErrorMessage(
            verificationsQuery.error,
            "The verification queue could not be loaded.",
          )}
          onRetry={() => void verificationsQuery.refetch()}
          title="Could not load verifications"
        />
      ) : items.length === 0 ? (
        <AdminSectionCard
          description="Nothing is waiting in this view right now."
          title="No verification submissions"
        >
          <p className="text-body text-muted-foreground">
            Try another status filter, or refresh to check for new
            submissions.
          </p>
        </AdminSectionCard>
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {items.map((item) => (
              <VerificationCard
                canReview={canReview}
                item={item}
                key={item.id}
                onReview={(entry, action) => setReview({ item: entry, action })}
              />
            ))}
          </div>

          <div className="hidden overflow-hidden rounded-2xl border border-border-soft bg-card shadow-card md:block">
            <div className="overflow-x-auto">
              <table className="min-w-full text-left">
                <thead>
                  <tr className="border-b border-border-soft bg-surface-subtle/60 text-micro font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    <th className="px-4 py-3 font-semibold">Business</th>
                    <th className="px-4 py-3 font-semibold">ID</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Submitted</th>
                    <th className="px-4 py-3 font-semibold">Review</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-soft">
                  {items.map((item) => {
                    const reason = reasonText(item);
                    return (
                      <tr key={item.id} className="align-top">
                        <td className="px-4 py-3">
                          <Link
                            className="font-medium text-mainGreen underline-offset-2 hover:underline"
                            to={`/admin/businesses/${encodeURIComponent(item.tenantId)}`}
                          >
                            {item.businessName}
                          </Link>
                          <p className="text-caption text-muted-foreground">
                            {item.ownerName ? `${item.ownerName} · ` : ""}
                            {item.ownerEmail || "No owner email"}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-body text-foreground">
                          {VERIFICATION_ID_LABELS[item.idType]} ending{" "}
                          {item.idLast4}
                          {reason && (
                            <p className="mt-1 max-w-56 break-words text-caption text-muted-foreground">
                              {reason}
                            </p>
                          )}
                          {item.providerReference && (
                            <p className="mt-1 max-w-56 break-all font-mono text-micro text-muted-foreground">
                              {item.providerReference}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <VerificationStatusBadge status={item.status} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-caption text-muted-foreground">
                          {formatDateTime(item.submittedAt)}
                        </td>
                        <td className="px-4 py-3 text-caption text-muted-foreground">
                          {item.reviewedAt ? (
                            <>
                              <span className="block whitespace-nowrap text-foreground">
                                {formatDateTime(item.reviewedAt)}
                              </span>
                              {item.reviewerRole && (
                                <span>
                                  {item.reviewerRole === "admin"
                                    ? "Admin"
                                    : "Super admin"}
                                </span>
                              )}
                            </>
                          ) : (
                            "Not reviewed"
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {item.status === "manual_review" ? (
                            canReview ? (
                              <div className="flex justify-end gap-2">
                                <Button
                                  className="h-11 rounded-full"
                                  onClick={() =>
                                    setReview({ item, action: "approve" })
                                  }
                                  type="button"
                                >
                                  Approve
                                </Button>
                                <Button
                                  className="h-11 rounded-full"
                                  onClick={() =>
                                    setReview({ item, action: "reject" })
                                  }
                                  type="button"
                                  variant="outline"
                                >
                                  Reject
                                </Button>
                              </div>
                            ) : (
                              <p className="text-right text-caption text-muted-foreground">
                                Staff only
                              </p>
                            )
                          ) : (
                            <p className="text-right text-caption text-muted-foreground">
                              {item.status === "verified"
                                ? "Approved"
                                : item.status === "pending"
                                  ? "Checking"
                                  : "Rejected"}
                            </p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-caption text-muted-foreground">
              Showing {from}–{to} of {total} · Page {filters.page} of{" "}
              {totalPages}
            </p>
            <div className="flex items-center gap-2">
              <Button
                className="h-11 rounded-full"
                disabled={filters.page <= 1 || verificationsQuery.isFetching}
                onClick={() => setPage(filters.page - 1)}
                type="button"
                variant="outline"
              >
                Previous
              </Button>
              <Button
                className="h-11 rounded-full"
                disabled={
                  filters.page >= totalPages || verificationsQuery.isFetching
                }
                onClick={() => setPage(filters.page + 1)}
                type="button"
                variant="outline"
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}

      {verificationsQuery.isFetching && !verificationsQuery.isPending && (
        <div aria-hidden="true" className="flex items-center gap-2">
          <Skeleton className="h-1 w-full" />
        </div>
      )}

      {review && reviewSubmission && (
        <VerificationReviewDialog
          action={review.action}
          onClose={() => setReview(null)}
          submission={reviewSubmission}
        />
      )}
    </div>
  );
}
