import type { ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { useLocation, useNavigate } from "react-router";
import { Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import Modal from "@/components/ui/modal";
import {
  adminAuthFailureTarget,
  isAdminSuperAdminRequiredError,
  useAdminSupportAction,
} from "@/features/admin/api";
import {
  ADMIN_SUPPORT_ACTIONS,
  buildAdminSupportRequest,
  type AdminSupportTarget,
} from "@/lib/admin-support";
import { getErrorMessage } from "@/lib/admin";
import {
  adminApplySubscriptionPaymentSchema,
  adminReconcileSubscriptionSchema,
  adminRetryEmailQueueEntrySchema,
  adminRetryWebhookEventSchema,
} from "@/lib/validations";
import { cn, queryClient } from "@/lib/utils";

const REASON_MAX_LENGTH = 300;

const SUPPORT_SCHEMAS = {
  "retry-webhook": adminRetryWebhookEventSchema,
  "retry-email": adminRetryEmailQueueEntrySchema,
  "reconcile-subscription": adminReconcileSubscriptionSchema,
  "apply-subscription-payment": adminApplySubscriptionPaymentSchema,
} as const;

type SupportFormValues = {
  reason: string;
  confirmation: string;
};

export type SupportActionCopyOverride = {
  dialogTitle?: string;
  consequences?: string;
  submitLabel?: string;
  pendingLabel?: string;
};

/**
 * Shared confirmation dialog for Phase 3 support actions: required reason
 * with a counter, exact confirmation phrase, pending state and the same
 * stale-session handling as the other admin mutations.
 */
export default function SupportActionDialog({
  target,
  context,
  copy,
  onClose,
}: {
  target: AdminSupportTarget;
  context?: ReactNode;
  copy?: SupportActionCopyOverride;
  onClose: () => void;
}) {
  const config = ADMIN_SUPPORT_ACTIONS[target.action];
  const supportMutation = useAdminSupportAction();
  const navigate = useNavigate();
  const location = useLocation();

  const dialogTitle = copy?.dialogTitle ?? config.dialogTitle;
  const consequences = copy?.consequences ?? config.consequences;
  const submitLabel = copy?.submitLabel ?? config.submitLabel;
  const pendingLabel = copy?.pendingLabel ?? config.pendingLabel;

  const schema = SUPPORT_SCHEMAS[target.action];

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SupportFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { reason: "", confirmation: "" },
  });

  const reasonValue = useWatch({ control, name: "reason" }) ?? "";

  const close = () => {
    reset({ reason: "", confirmation: "" });
    supportMutation.reset();
    onClose();
  };

  const submit = (values: SupportFormValues) => {
    supportMutation.mutate(
      {
        target,
        body: buildAdminSupportRequest(values),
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
          if (isAdminSuperAdminRequiredError(error)) {
            toast.error(
              getErrorMessage(
                error,
                "Only a super admin can perform support actions.",
              ),
            );
            void queryClient.invalidateQueries({ queryKey: ["session"] });
            return;
          }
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

  const reasonId = `admin-support-${target.action}-reason`;
  const confirmationId = `admin-support-${target.action}-confirmation`;

  return (
    <Modal
      description="Changes take effect immediately and are recorded in the admin audit trail."
      isOpen
      setIsOpen={(open) => {
        if (!open) close();
      }}
      title={dialogTitle}
    >
      <form className="space-y-4" noValidate onSubmit={handleSubmit(submit)}>
        {context && (
          <div className="rounded-xl border border-border-soft bg-surface-subtle/50 p-3 text-caption leading-5 text-muted-foreground">
            {context}
          </div>
        )}

        <div className="flex items-start gap-2 rounded-xl border border-border-soft bg-surface-subtle p-3 text-caption leading-5 text-muted-foreground">
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>{consequences}</p>
        </div>

        <div className="space-y-1.5">
          <FormBox
            errors={errors.reason}
            id={reasonId}
            inputType="textarea"
            label="Reason (required)"
            name="reason"
            placeholder="Describe why this support action is needed"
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
            disabled={supportMutation.isPending}
            onClick={close}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="h-11 w-full rounded-full sm:w-auto"
            disabled={supportMutation.isPending}
            type="submit"
            variant={config.destructive ? "destructive" : "default"}
          >
            {supportMutation.isPending && (
              <Loader2 aria-hidden="true" className="animate-spin" />
            )}
            {supportMutation.isPending ? pendingLabel : submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
