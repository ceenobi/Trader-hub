import { useQuery } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangle,
  BadgeCheck,
  Clock,
  Info,
  ShieldCheck,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { toast } from "sonner";
import type z from "zod";
import ActionBtn from "@/components/ui/actionBtn";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import { Skeleton } from "@/components/ui/skeleton";
import VerificationStatusBadge from "@/features/kyc/status-badge";
import {
  getTenantVerificationQuery,
  useSubmitVerification,
} from "@/features/tenant/api";
import {
  ID_TYPE_OPTIONS,
  isVerificationActiveStatus,
  verificationProgressPercent,
  verificationRejectionDetail,
  verificationReviewDetail,
} from "@/lib/kyc";
import { cn, formatDate, formatKobo } from "@/lib/utils";
import { verificationSubmitSchema } from "@/lib/validations";
import { getSessionQuery } from "@/middlewares/auth";
import type { VerificationSubmission } from "@/types";

type VerificationFormData = z.infer<typeof verificationSubmitSchema>;

function SubmissionSummary({ submission }: { submission: VerificationSubmission }) {
  return (
    <div className="rounded-2xl border border-border-soft bg-surface-subtle/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <VerificationStatusBadge status={submission.status} />
        <span className="text-body font-medium text-mainBlack">
          {submission.idType} ending {submission.idLast4}
        </span>
      </div>
      <p className="mt-1 text-caption text-softGray">
        Submitted {formatDate(submission.submittedAt)}
      </p>
    </div>
  );
}

export default function VerificationSettings() {
  const sessionQuery = useQuery(getSessionQuery());
  const isOwner = sessionQuery.data?.tenantRole === "owner";
  const verificationQuery = useQuery({
    ...getTenantVerificationQuery(),
    enabled: isOwner,
  });
  const submitVerification = useSubmitVerification();

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<VerificationFormData>({
    resolver: zodResolver(verificationSubmitSchema),
    defaultValues: { idType: "BVN", idNumber: "", fullName: "", dateOfBirth: "" },
  });

  if (!isOwner && !sessionQuery.isPending) {
    return (
      <section className="space-y-3 rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6">
        <h2 className="font-heading text-lg font-bold tracking-tight text-mainBlack">
          Identity verification
        </h2>
        <p className="max-w-prose text-body leading-6 text-softGray">
          Only the business owner can view or submit identity verification for
          this business. Ask the owner to complete it when online collections
          reach the limit.
        </p>
      </section>
    );
  }

  if (verificationQuery.isPending) {
    return (
      <div className="space-y-5" role="status" aria-label="Loading verification">
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (verificationQuery.isError || !verificationQuery.data) {
    return (
      <section
        className="flex flex-col items-start gap-4 rounded-2xl border border-status-out/30 bg-status-out-bg p-6 text-status-out sm:flex-row sm:items-center sm:justify-between"
        role="alert"
      >
        <div>
          <h2 className="font-heading text-title font-bold">
            Could not load verification status
          </h2>
          <p className="mt-1 text-body leading-6">
            {verificationQuery.error instanceof Error
              ? verificationQuery.error.message
              : "Try again in a moment."}
          </p>
        </div>
        <Button
          className="h-11 rounded-full border-current bg-card/80 text-current hover:bg-card"
          onClick={() => void verificationQuery.refetch()}
          type="button"
          variant="outline"
        >
          Try again
        </Button>
      </section>
    );
  }

  const state = verificationQuery.data;
  const {
    verificationTier,
    onlineCollectionsKobo,
    tier1ThresholdKobo,
    warningThresholdKobo,
    onlineCollectionsCapped,
    attemptsRemaining,
    submission,
  } = state;

  const percent = verificationProgressPercent(
    onlineCollectionsKobo,
    tier1ThresholdKobo,
  );
  const nearLimit =
    !onlineCollectionsCapped && onlineCollectionsKobo >= warningThresholdKobo;
  const submissionActive = isVerificationActiveStatus(submission?.status);
  const canSubmit =
    verificationTier === 0 && !submissionActive && attemptsRemaining > 0;

  const submit = async (values: VerificationFormData) => {
    try {
      const response = await submitVerification.mutateAsync(values);
      if (response.body.submission?.status === "rejected") {
        toast.error(response.message);
      } else {
        toast.success(response.message);
      }
      reset({
        idType: values.idType,
        idNumber: "",
        fullName: "",
        dateOfBirth: "",
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not submit verification.",
      );
    }
  };

  return (
    <div className="space-y-5">
      {verificationTier === 1 ? (
        <section className="space-y-3 rounded-2xl border border-status-healthy/25 bg-status-healthy-bg p-5 text-status-healthy sm:p-6">
          <div className="flex items-start gap-3">
            <BadgeCheck aria-hidden="true" className="mt-0.5 size-6 shrink-0" />
            <div>
              <h2 className="font-heading text-lg font-bold tracking-tight">
                Your business is verified
              </h2>
              <p className="mt-1 max-w-prose text-body leading-6">
                Tier 1 verification is complete. The online collections limit
                is lifted, so customers can keep checking out online on your
                bills.
              </p>
            </div>
          </div>
        </section>
      ) : (
        <section className="space-y-5 rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="font-heading text-lg font-bold tracking-tight text-mainBlack">
                Online collections
              </h2>
              <p className="mt-1 max-w-prose text-body leading-6 text-softGray">
                Online collections count when customers pay your invoices
                online. Once you reach {formatKobo(tier1ThresholdKobo)}, new
                online checkouts pause and customers pay by bank transfer until
                you are verified. Cash, manual payments and bank transfers you
                record yourself do not count.
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-surface-subtle px-3 py-1 text-caption font-semibold tabular-nums text-mainBlack">
              {percent}% of limit
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-heading text-2xl font-bold tabular-nums text-mainBlack">
                {formatKobo(onlineCollectionsKobo)}
              </p>
              <p className="text-caption text-softGray">
                of {formatKobo(tier1ThresholdKobo)} limit
              </p>
            </div>
            <div
              aria-label="Online collections toward the verification limit"
              aria-valuemax={100}
              aria-valuemin={0}
              aria-valuenow={percent}
              className="h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle"
              role="progressbar"
            >
              <div
                className={cn(
                  "h-full rounded-full transition-[width]",
                  onlineCollectionsCapped
                    ? "bg-status-out"
                    : nearLimit
                      ? "bg-status-low"
                      : "bg-mainGreen",
                )}
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-micro text-softGray">
              <span>Warning at {formatKobo(warningThresholdKobo)}</span>
              <span>Limit at {formatKobo(tier1ThresholdKobo)}</span>
            </div>
          </div>

          {onlineCollectionsCapped && (
            <Alert
              className="border-status-out/25 bg-status-out/5 text-warm-ink dark:bg-status-out/10"
              role="status"
            >
              <AlertTriangle aria-hidden="true" className="text-status-out" />
              <AlertTitle>Online checkout is paused until you verify</AlertTitle>
              <AlertDescription className="text-warm-ink/80">
                You have reached the {formatKobo(tier1ThresholdKobo)} online
                collections limit. New online checkouts are switched off on
                your bills, and customers are shown your bank account to pay by
                transfer instead. Your records are unchanged.
              </AlertDescription>
            </Alert>
          )}

          {nearLimit && (
            <Alert
              className="border-status-low/25 bg-status-low-bg/60 text-warm-ink dark:bg-status-low-bg/20"
              role="status"
            >
              <AlertTriangle aria-hidden="true" className="text-status-low" />
              <AlertTitle>You’re close to the online payments limit</AlertTitle>
              <AlertDescription className="text-warm-ink/80">
                Verify your business before online collections reach{" "}
                {formatKobo(tier1ThresholdKobo)} so online checkout stays open.
              </AlertDescription>
            </Alert>
          )}
        </section>
      )}

      {submission && (
        <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6">
          <div>
            <h2 className="font-heading text-lg font-bold tracking-tight text-mainBlack">
              Verification status
            </h2>
            <p className="mt-1 text-body text-softGray">
              What happened with your latest submission.
            </p>
          </div>

          <SubmissionSummary submission={submission} />

          {submission.status === "pending" && (
            <p className="flex items-start gap-2 text-body leading-6 text-softGray">
              <Clock aria-hidden="true" className="mt-1 size-4 shrink-0" />
              We’re checking your details with the ID provider. Keep this page
              open or come back in a moment.
            </p>
          )}

          {submission.status === "manual_review" && (
            <Alert className="border-mainGreen/20 bg-brand-soft text-brand-forest dark:border-lime/25 dark:bg-lime/10 dark:text-mainBlack">
              <Info aria-hidden="true" />
              <AlertTitle>Your verification is being reviewed</AlertTitle>
              <AlertDescription className="text-brand-forest/80 dark:text-mainBlack/75">
                {verificationReviewDetail(submission)} Our team will review
                this submission and email you the outcome. You cannot submit
                another one while it is under review.
              </AlertDescription>
            </Alert>
          )}

          {submission.status === "rejected" && (
            <Alert
              className="border-status-out/25 bg-status-out/5 text-warm-ink dark:bg-status-out/10"
              role="status"
            >
              <AlertTriangle aria-hidden="true" className="text-status-out" />
              <AlertTitle>We couldn’t confirm your identity</AlertTitle>
              <AlertDescription className="text-warm-ink/80">
                {verificationRejectionDetail(submission)}
                {attemptsRemaining > 0
                  ? ` You have ${attemptsRemaining} ${
                      attemptsRemaining === 1 ? "attempt" : "attempts"
                    } left in the next 24 hours.`
                  : " You have used all attempts for now. Try again in 24 hours."}
              </AlertDescription>
            </Alert>
          )}
        </section>
      )}

      {verificationTier === 0 && !submissionActive && attemptsRemaining === 0 && (
        <Alert
          className="border-status-low/25 bg-status-low-bg/60 text-warm-ink dark:bg-status-low-bg/20"
          role="status"
        >
          <Clock aria-hidden="true" className="text-status-low" />
          <AlertTitle>Too many failed attempts</AlertTitle>
          <AlertDescription className="text-warm-ink/80">
            You can try again in 24 hours. Check that the name and date of
            birth match your ID exactly.
          </AlertDescription>
        </Alert>
      )}

      {canSubmit && (
        <section className="space-y-5 rounded-2xl border border-border-soft bg-card p-5 shadow-card sm:p-6">
          <div>
            <h2 className="flex items-center gap-2 font-heading text-lg font-bold tracking-tight text-mainBlack">
              <ShieldCheck
                aria-hidden="true"
                className="size-5 text-mainGreen"
              />
              Verify your business
            </h2>
            <p className="mt-1 max-w-prose text-body leading-6 text-softGray">
              Confirm your identity with your BVN or NIN to lift the online
              collections limit. This is not required to use Ownashop or to
              keep selling; it only keeps online checkout open above the limit.
            </p>
          </div>

          <form
            className="space-y-4"
            noValidate
            onSubmit={handleSubmit(submit, () =>
              toast.error("Check the highlighted fields and try again."),
            )}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <FormBox
                control={control}
                errors={errors.idType}
                id="verification-id-type"
                inputType="select"
                label="ID type"
                name="idType"
                options={ID_TYPE_OPTIONS}
                register={register}
                type="select"
              />
              <FormBox
                autoComplete="off"
                errors={errors.idNumber}
                id="verification-id-number"
                label="BVN or NIN"
                name="idNumber"
                placeholder="11 digits"
                register={register}
                registerOptions={{ maxLength: 11 }}
                type="text"
              />
              <FormBox
                autoComplete="name"
                errors={errors.fullName}
                id="verification-full-name"
                label="Full name as it appears on your ID"
                name="fullName"
                placeholder="First middle last name"
                register={register}
                type="text"
              />
              <FormBox
                errors={errors.dateOfBirth}
                id="verification-date-of-birth"
                label="Date of birth"
                name="dateOfBirth"
                register={register}
                type="date"
              />
            </div>

            <p className="rounded-2xl bg-surface-subtle px-4 py-3 text-caption leading-5 text-softGray">
              We send the number to Prembly, our identity verification
              provider, and compare the record it returns with the name and
              date of birth you enter. Ownashop stores only the result, a
              provider reference and the last 4 digits - never the full number,
              photo, provider record, or the verification form's name and date
              of birth.
              Read more in our{" "}
              <Link
                className="font-medium text-mainGreen underline underline-offset-2"
                to="/privacy"
              >
                Privacy Policy
              </Link>
              . You have {attemptsRemaining}{" "}
              {attemptsRemaining === 1 ? "attempt" : "attempts"} left in the
              next 24 hours.
            </p>

            <div className="flex justify-end">
              <ActionBtn
                className="h-11 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
                loading={submitVerification.isPending}
                text={
                  submitVerification.isPending
                    ? "Checking your ID…"
                    : "Submit for verification"
                }
                type="submit"
              />
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
