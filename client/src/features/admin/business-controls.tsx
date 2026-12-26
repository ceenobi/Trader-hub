import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import { useLocation, useNavigate } from "react-router";
import type { z } from "zod";
import { Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import Modal from "@/components/ui/modal";
import {
  adminAuthFailureTarget,
  isAdminSuperAdminRequiredError,
  useAdminBusinessControl,
} from "@/features/admin/api";
import {
  AdminSectionCard,
  BusinessStandingBadge,
  FlagBadge,
} from "@/features/admin/components";
import {
  ADMIN_BUSINESS_CONTROLS,
  buildAdminBusinessControlRequest,
  canManageBusinessControls,
} from "@/lib/admin-controls";
import { getErrorMessage } from "@/lib/admin";
import {
  adminPausePaymentsSchema,
  adminRestoreBusinessSchema,
  adminResumePaymentsSchema,
  adminSuspendBusinessSchema,
} from "@/lib/validations";
import { cn, formatDateTime, queryClient } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type {
  AdminBusinessControlAction,
  AdminBusinessDetailBody,
} from "@/types";

const REASON_MAX_LENGTH = 300;

function BusinessControlDialog({
  action,
  onClose,
  tenantId,
}: {
  action: AdminBusinessControlAction;
  onClose: () => void;
  tenantId: string;
}) {
  const config = ADMIN_BUSINESS_CONTROLS[action];
  const destructive = action === "suspend" || action === "pause";
  const controlMutation = useAdminBusinessControl();
  const navigate = useNavigate();
  const location = useLocation();

  const schema =
    action === "suspend"
      ? adminSuspendBusinessSchema
      : action === "restore"
        ? adminRestoreBusinessSchema
        : action === "pause"
          ? adminPausePaymentsSchema
          : adminResumePaymentsSchema;
  type ControlFormValues = z.infer<typeof schema>;

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ControlFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { reason: "", confirmation: "" },
  });

  const reasonValue = useWatch({ control, name: "reason" }) ?? "";

  const closeAndReset = () => {
    reset({ reason: "", confirmation: "" });
    onClose();
  };

  const submit = (values: ControlFormValues) => {
    controlMutation.mutate(
      {
        action,
        tenantId,
        body: buildAdminBusinessControlRequest(action, values),
      },
      {
        onSuccess: (response) => {
          if (response.body.changed) {
            toast.success(response.message);
          } else {
            toast.info(response.message);
          }
          closeAndReset();
        },
        onError: (error) => {
          if (isAdminSuperAdminRequiredError(error)) {
            toast.error(
              getErrorMessage(
                error,
                "Only a super admin can change business controls.",
              ),
            );
            void queryClient.invalidateQueries({ queryKey: ["session"] });
            return;
          }
          const target = adminAuthFailureTarget(error);
          if (target) {
            const current = `${location.pathname}${location.search}`;
            if (target === "setup-2fa") {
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

  const reasonId = `admin-control-${action}-reason`;
  const confirmationId = `admin-control-${action}-confirmation`;

  return (
    <Modal
      description="Changes take effect immediately and are recorded in the admin audit trail."
      isOpen
      setIsOpen={(open) => {
        if (!open) closeAndReset();
      }}
      title={config.dialogTitle}
    >
      <form className="space-y-4" noValidate onSubmit={handleSubmit(submit)}>
        <div
          className={cn(
            "flex items-start gap-2 rounded-xl border p-3 text-caption leading-5",
            destructive
              ? "border-status-out/30 bg-status-out-bg text-status-out"
              : "border-border-soft bg-surface-subtle text-muted-foreground",
          )}
        >
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>{config.consequences}</p>
        </div>

        <div className="space-y-1.5">
          <FormBox
            errors={errors.reason}
            id={reasonId}
            inputType="textarea"
            label={config.reasonRequired ? "Reason (required)" : "Reason (optional)"}
            name="reason"
            placeholder={
              config.reasonRequired
                ? "e.g. Confirmed fraud report"
                : "e.g. Review complete"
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
            disabled={controlMutation.isPending}
            onClick={closeAndReset}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="h-11 w-full rounded-full sm:w-auto"
            disabled={controlMutation.isPending}
            type="submit"
            variant={destructive ? "destructive" : "default"}
          >
            {controlMutation.isPending && (
              <Loader2 aria-hidden="true" className="animate-spin" />
            )}
            {controlMutation.isPending
              ? config.pendingLabel
              : config.submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function BusinessControlsCard({
  business,
}: {
  business: AdminBusinessDetailBody["business"];
}) {
  const sessionQuery = useQuery(getSessionQuery());
  const session = sessionQuery.data ?? null;
  const canManage = canManageBusinessControls(session);
  const [activeAction, setActiveAction] =
    useState<AdminBusinessControlAction | null>(null);

  const isSuspended = Boolean(business.suspendedAt);
  const isPaymentsPaused = Boolean(business.paymentsSuspendedAt);

  return (
    <AdminSectionCard
      action={<BusinessStandingBadge status={business.status} />}
      description="Account access and online payments are controlled separately. Every change is recorded in the admin audit trail."
      title="Business controls"
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section
          aria-label="Account access"
          className="flex flex-col gap-3 rounded-xl border border-border-soft bg-surface-subtle/40 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-heading text-title font-bold tracking-tight text-foreground">
              Account access
            </h3>
            <FlagBadge
              active={isSuspended}
              activeLabel="Suspended"
              activeTone="out"
              inactiveLabel="Active"
            />
          </div>

          {isSuspended ? (
            <dl className="space-y-1 text-caption leading-5 text-muted-foreground">
              <div className="flex flex-wrap gap-x-1.5">
                <dt className="font-medium text-foreground">Suspended at</dt>
                <dd>
                  {business.suspendedAt
                    ? formatDateTime(business.suspendedAt)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-foreground">Reason</dt>
                <dd className="break-words">
                  {business.suspendedReason || "No reason recorded"}
                </dd>
              </div>
              <div className="flex flex-wrap gap-x-1.5">
                <dt className="font-medium text-foreground">Suspended by</dt>
                <dd>{business.suspendedBy?.name ?? "Unknown staff member"}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-caption leading-5 text-muted-foreground">
              Members can sign in and use the app. Public invoice and statement
              pages are live.
            </p>
          )}

          {canManage && (
            <div className="mt-auto pt-1">
              {isSuspended ? (
                <Button
                  className="h-11 w-full rounded-full sm:w-auto"
                  onClick={() => setActiveAction("restore")}
                  type="button"
                  variant="outline"
                >
                  Restore business
                </Button>
              ) : (
                <Button
                  className="h-11 w-full rounded-full sm:w-auto"
                  onClick={() => setActiveAction("suspend")}
                  type="button"
                  variant="destructive"
                >
                  Suspend business
                </Button>
              )}
            </div>
          )}
        </section>

        <section
          aria-label="Online payments"
          className="flex flex-col gap-3 rounded-xl border border-border-soft bg-surface-subtle/40 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-heading text-title font-bold tracking-tight text-foreground">
              Online payments
            </h3>
            <FlagBadge
              active={isPaymentsPaused}
              activeLabel="Paused"
              activeTone="low"
              inactiveLabel="Not paused"
            />
          </div>

          {isPaymentsPaused ? (
            <dl className="space-y-1 text-caption leading-5 text-muted-foreground">
              <div className="flex flex-wrap gap-x-1.5">
                <dt className="font-medium text-foreground">Paused at</dt>
                <dd>
                  {business.paymentsSuspendedAt
                    ? formatDateTime(business.paymentsSuspendedAt)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-foreground">Reason</dt>
                <dd className="break-words">
                  {business.paymentsSuspendedReason || "No reason recorded"}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-caption leading-5 text-muted-foreground">
              Online checkout is available where Paystack is configured. Bank
              transfer and public pages keep working.
            </p>
          )}

          {isSuspended && (
            <p className="text-caption leading-5 text-status-low">
              This business is also suspended. Account access stays blocked
              until it is restored; the two controls are independent.
            </p>
          )}

          {canManage && (
            <div className="mt-auto pt-1">
              {isPaymentsPaused ? (
                <Button
                  className="h-11 w-full rounded-full sm:w-auto"
                  onClick={() => setActiveAction("resume")}
                  type="button"
                  variant="outline"
                >
                  Resume online payments
                </Button>
              ) : (
                <Button
                  className="h-11 w-full rounded-full sm:w-auto"
                  onClick={() => setActiveAction("pause")}
                  type="button"
                  variant="destructive"
                >
                  Pause online payments
                </Button>
              )}
            </div>
          )}
        </section>
      </div>

      {!canManage && (
        <p className="mt-4 text-caption text-muted-foreground">
          Only a super admin can change business controls.
        </p>
      )}

      {canManage && activeAction && (
        <BusinessControlDialog
          action={activeAction}
          key={activeAction}
          onClose={() => setActiveAction(null)}
          tenantId={business.id}
        />
      )}
    </AdminSectionCard>
  );
}
