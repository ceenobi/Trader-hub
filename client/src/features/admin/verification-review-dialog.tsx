import type { ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import type z from "zod";
import { useForm, useWatch } from "react-hook-form";
import { useLocation, useNavigate } from "react-router";
import { Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import Modal from "@/components/ui/modal";
import {
  adminAuthFailureTarget,
  useAdminVerificationReview,
} from "@/features/admin/api";
import {
  ADMIN_VERIFICATION_REVIEW_CONFIG,
  buildAdminVerificationReviewRequest,
} from "@/lib/kyc";
import { getErrorMessage } from "@/lib/admin";
import {
  adminApproveVerificationSchema,
  adminRejectVerificationSchema,
} from "@/lib/validations";
import { cn, queryClient } from "@/lib/utils";
import type {
  AdminVerificationReviewAction,
  VerificationIdType,
  VerificationStatus,
} from "@/types";

const REASON_MAX_LENGTH = 300;

export type ReviewableVerification = {
  id: string;
  tenantId: string;
  businessName: string;
  idType: VerificationIdType;
  idLast4: string;
  status: VerificationStatus;
};

/**
 * Confirmation dialog for approving or rejecting a manual-review Tier 1
 * verification. Both platform staff roles may decide; stale-session handling
 * matches the other admin mutations.
 */
export default function VerificationReviewDialog({
  submission,
  action,
  context,
  onClose,
}: {
  submission: ReviewableVerification;
  action: AdminVerificationReviewAction;
  context?: ReactNode;
  onClose: () => void;
}) {
  const config = ADMIN_VERIFICATION_REVIEW_CONFIG[action];
  const reviewMutation = useAdminVerificationReview();
  const navigate = useNavigate();
  const location = useLocation();

  const schema =
    action === "approve"
      ? adminApproveVerificationSchema
      : adminRejectVerificationSchema;
  type ReviewFormValues = z.infer<typeof schema>;

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ReviewFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { reason: "", confirmation: "" },
  });

  const reasonValue = useWatch({ control, name: "reason" }) ?? "";

  const close = () => {
    reset({ reason: "", confirmation: "" });
    reviewMutation.reset();
    onClose();
  };

  const submit = (values: ReviewFormValues) => {
    reviewMutation.mutate(
      {
        submissionId: submission.id,
        tenantId: submission.tenantId,
        action,
        body: buildAdminVerificationReviewRequest(action, values),
      },
      {
        onSuccess: (response) => {
          if (response.body.changed) {
            toast.success(response.message);
          } else {
            toast.info(response.message);
          }
          close();
        },
        onError: (error) => {
          const targetPath = adminAuthFailureTarget(error);
          if (targetPath) {
            const current = `${location.pathname}${location.search}`;
            if (targetPath === "setup-2fa") {
              void queryClient.invalidateQueries({ queryKey: ["session"] });
              navigate(
                `/admin/setup-2fa?redirectTo=${encodeURIComponent(current)}`,
                { replace: true },
              );
            } else {
              queryClient.removeQueries({ queryKey: ["session"] });
              navigate(`/admin/login?redirectTo=${encodeURIComponent(current)}`, {
                replace: true,
              });
            }
            return;
          }
          toast.error(getErrorMessage(error, config.fallbackError));
        },
      },
    );
  };

  const reasonId = `admin-verification-${action}-${submission.id}-reason`;
  const confirmationId = `admin-verification-${action}-${submission.id}-confirmation`;

  return (
    <Modal
      description="Changes take effect immediately and are recorded in the admin audit trail."
      isOpen
      setIsOpen={(open) => {
        if (!open) close();
      }}
      title={config.dialogTitle}
    >
      <form className="space-y-4" noValidate onSubmit={handleSubmit(submit)}>
        <div className="rounded-xl border border-border-soft bg-surface-subtle/50 p-3 text-caption leading-5 text-muted-foreground">
          {context ?? (
            <>
              <span className="font-semibold text-foreground">
                {submission.businessName}
              </span>{" "}
              · {submission.idType} ending {submission.idLast4}
            </>
          )}
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-border-soft bg-surface-subtle p-3 text-caption leading-5 text-muted-foreground">
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>{config.consequences}</p>
        </div>

        <div className="space-y-1.5">
          <FormBox
            errors={errors.reason}
            id={reasonId}
            inputType="textarea"
            label={
              config.reasonRequired ? "Reason (required)" : "Reason (optional)"
            }
            name="reason"
            placeholder={
              action === "approve"
                ? "Optional note for the business owner"
                : "Explain why the verification is being rejected"
            }
            register={register}
            registerOptions={{ maxLength: REASON_MAX_LENGTH }}
            type="text"
          />
          <div className="flex items-start justify-between gap-3 text-micro text-muted-foreground">
            <span>{config.reasonHint}</span>
            <span
              className={cn(
                "shrink-0 tabular-nums",
                reasonValue.length > REASON_MAX_LENGTH && "text-destructive",
              )}
            >
              {reasonValue.length}/{REASON_MAX_LENGTH}
            </span>
          </div>
        </div>

        <FormBox
          autoComplete="off"
          errors={errors.confirmation}
          id={confirmationId}
          label={`Type ${config.confirmation} to confirm`}
          name="confirmation"
          placeholder={config.confirmation}
          register={register}
          type="text"
        />

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            className="h-11 w-full rounded-full sm:w-auto"
            disabled={reviewMutation.isPending}
            onClick={close}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="h-11 w-full rounded-full sm:w-auto"
            disabled={reviewMutation.isPending}
            type="submit"
            variant={action === "reject" ? "destructive" : "default"}
          >
            {reviewMutation.isPending && (
              <Loader2 aria-hidden="true" className="animate-spin" />
            )}
            {reviewMutation.isPending
              ? config.pendingLabel
              : config.submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
