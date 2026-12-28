import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { useLocation, useNavigate } from "react-router";
import type { z } from "zod";
import {
  Check,
  Copy,
  Loader2,
  ShieldAlert,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import Modal from "@/components/ui/modal";
import {
  adminAuthFailureTarget,
  isAdminSuperAdminRequiredError,
  useAdminCreateStaff,
  useAdminStaffControl,
} from "@/features/admin/api";
import {
  FlagBadge,
  StaffRoleBadge,
  StaffStatusBadge,
} from "@/features/admin/components";
import {
  ADMIN_STAFF_CONTROLS,
  buildAdminStaffMutationRequest,
  staffActionAvailability,
} from "@/lib/admin-staff";
import {
  STAFF_ROLE_LABELS,
  STAFF_ROLES,
  getErrorMessage,
} from "@/lib/admin";
import {
  adminCreateStaffSchema,
  adminDemoteStaffSchema,
  adminPromoteStaffSchema,
  adminResetStaffTwoFactorSchema,
  adminRestoreStaffSchema,
  adminRevokeStaffSessionsSchema,
  adminSuspendStaffSchema,
} from "@/lib/validations";
import { cn, queryClient } from "@/lib/utils";
import type {
  AdminCreateStaffBody,
  AdminStaffListItem,
  AdminStaffMutationAction,
} from "@/types";

const REASON_MAX_LENGTH = 300;

const ROLE_OPTIONS = STAFF_ROLES.map((role) => ({
  id: role,
  name: STAFF_ROLE_LABELS[role],
}));

const STAFF_ACTIONS: readonly AdminStaffMutationAction[] = [
  "promote",
  "demote",
  "suspend",
  "restore",
  "revoke-sessions",
  "reset-2fa",
];

const STAFF_CONTROL_SCHEMAS = {
  promote: adminPromoteStaffSchema,
  demote: adminDemoteStaffSchema,
  suspend: adminSuspendStaffSchema,
  restore: adminRestoreStaffSchema,
  "revoke-sessions": adminRevokeStaffSessionsSchema,
  "reset-2fa": adminResetStaffTwoFactorSchema,
} as const;

/**
 * Shared error handling for staff mutations: a stale super-admin session gets
 * a toast plus a session refresh, auth failures redirect to the right admin
 * screen, and everything else surfaces the server message.
 */
const useStaffMutationError = () => {
  const navigate = useNavigate();
  const location = useLocation();

  return (error: unknown, fallback: string) => {
    if (isAdminSuperAdminRequiredError(error)) {
      toast.error(
        getErrorMessage(error, "Only a super admin can perform this action."),
      );
      void queryClient.invalidateQueries({ queryKey: ["session"] });
      return;
    }
    const target = adminAuthFailureTarget(error);
    if (target) {
      const current = `${location.pathname}${location.search}`;
      if (target === "setup-2fa") {
        void queryClient.invalidateQueries({ queryKey: ["session"] });
        navigate(`/admin/setup-2fa?redirectTo=${encodeURIComponent(current)}`, {
          replace: true,
        });
      } else {
        queryClient.removeQueries({ queryKey: ["session"] });
        navigate(`/admin/login?redirectTo=${encodeURIComponent(current)}`, {
          replace: true,
        });
      }
      return;
    }
    toast.error(getErrorMessage(error, fallback));
  };
};

type CreateStaffFormValues = z.infer<typeof adminCreateStaffSchema>;

export function CreateStaffDialog({ onClose }: { onClose: () => void }) {
  const createMutation = useAdminCreateStaff();
  const handleError = useStaffMutationError();
  const [created, setCreated] = useState<AdminCreateStaffBody | null>(null);
  const [copied, setCopied] = useState(false);

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateStaffFormValues>({
    resolver: zodResolver(adminCreateStaffSchema),
    defaultValues: { name: "", email: "", role: "admin" },
  });

  const close = () => {
    setCreated(null);
    setCopied(false);
    reset({ name: "", email: "", role: "admin" });
    createMutation.reset();
    onClose();
  };

  const submit = (values: CreateStaffFormValues) => {
    createMutation.mutate(values, {
      onSuccess: (response) => {
        setCreated(response.body);
        reset({ name: "", email: "", role: "admin" });
      },
      onError: (error) =>
        handleError(error, "Could not create this staff account."),
    });
  };

  const copyPassword = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.oneTimePassword);
      setCopied(true);
      toast.success("One-time password copied.");
    } catch {
      toast.error("Could not copy the password. Select it and copy manually.");
    }
  };

  if (created) {
    return (
      <Modal
        description="Copy this one-time password now. It will not be shown again."
        isOpen
        setIsOpen={(open) => {
          if (!open) close();
        }}
        title="Staff account created"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-border-soft bg-surface-subtle/50 p-4 text-caption leading-5 text-muted-foreground">
            <p className="truncate text-body font-semibold text-foreground">
              {created.staff.name}
            </p>
            <p className="break-all">{created.staff.email}</p>
            <p className="mt-1">
              Role: {STAFF_ROLE_LABELS[created.staff.role]}
            </p>
          </div>

          <div className="space-y-1.5">
            <p
              className="text-caption font-medium text-muted-foreground"
              id="new-staff-password-label"
            >
              One-time password
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <code
                aria-labelledby="new-staff-password-label"
                className="block min-w-0 flex-1 select-all break-all rounded-xl border border-border-soft bg-surface-subtle px-3 py-2.5 font-mono text-body text-foreground"
              >
                {created.oneTimePassword}
              </code>
              <Button
                className="h-11 shrink-0 rounded-full"
                onClick={() => void copyPassword()}
                type="button"
                variant="outline"
              >
                {copied ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Copy aria-hidden="true" />
                )}
                {copied ? "Copied" : "Copy password"}
              </Button>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-status-low/30 bg-status-low-bg p-3 text-caption leading-5 text-status-low">
            <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p>
              This password is shown only once. Share it securely with the
              staff member. They must set up two-factor authentication before
              entering the admin console.
            </p>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              className="h-11 w-full rounded-full sm:w-auto"
              onClick={close}
              type="button"
            >
              Done
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      description="Creates a platform staff account and returns a generated password once."
      isOpen
      setIsOpen={(open) => {
        if (!open) close();
      }}
      title="Add staff member"
    >
      <form className="space-y-4" noValidate onSubmit={handleSubmit(submit)}>
        <FormBox
          autoComplete="off"
          errors={errors.name}
          id="create-staff-name"
          label="Full name"
          name="name"
          placeholder="e.g. Ada Obi"
          register={register}
          registerOptions={{ maxLength: 120 }}
          type="text"
        />
        <FormBox
          autoComplete="off"
          errors={errors.email}
          id="create-staff-email"
          label="Email address"
          name="email"
          placeholder="staff@ownashop.example"
          register={register}
          type="email"
        />
        <FormBox
          control={control}
          errors={errors.role}
          id="create-staff-role"
          inputType="select"
          label="Role"
          name="role"
          options={ROLE_OPTIONS}
          placeholder="Choose a role"
          register={register}
          type="select"
        />
        <p className="text-caption leading-5 text-muted-foreground">
          New staff start without two-factor authentication and must enroll an
          authenticator app before entering the admin console.
        </p>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            className="h-11 w-full rounded-full sm:w-auto"
            disabled={createMutation.isPending}
            onClick={close}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="h-11 w-full rounded-full sm:w-auto"
            disabled={createMutation.isPending}
            type="submit"
          >
            {createMutation.isPending ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <UserPlus aria-hidden="true" />
            )}
            {createMutation.isPending ? "Creating…" : "Create staff account"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function StaffControlDialog({
  action,
  staff,
  onClose,
}: {
  action: AdminStaffMutationAction;
  staff: AdminStaffListItem;
  onClose: () => void;
}) {
  const config = ADMIN_STAFF_CONTROLS[action];
  const controlMutation = useAdminStaffControl();
  const handleError = useStaffMutationError();

  const schema = STAFF_CONTROL_SCHEMAS[action];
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

  const close = () => {
    reset({ reason: "", confirmation: "" });
    controlMutation.reset();
    onClose();
  };

  const submit = (values: ControlFormValues) => {
    controlMutation.mutate(
      {
        action,
        userId: staff.id,
        body: buildAdminStaffMutationRequest(action, values),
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
        onError: (error) => handleError(error, config.fallbackError),
      },
    );
  };

  const reasonId = `admin-staff-${action}-reason`;
  const confirmationId = `admin-staff-${action}-confirmation`;

  return (
    <Modal
      description={`Changes to ${staff.name} take effect immediately and are recorded in the admin audit trail.`}
      isOpen
      setIsOpen={(open) => {
        if (!open) close();
      }}
      title={config.dialogTitle}
    >
      <form className="space-y-4" noValidate onSubmit={handleSubmit(submit)}>
        <div
          className={cn(
            "flex items-start gap-2 rounded-xl border p-3 text-caption leading-5",
            config.destructive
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
            label={
              config.reasonRequired ? "Reason (required)" : "Reason (optional)"
            }
            name="reason"
            placeholder={
              config.reasonRequired
                ? "Describe why this change is needed"
                : "Optional note for the audit trail"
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
            onClick={close}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="h-11 w-full rounded-full sm:w-auto"
            disabled={controlMutation.isPending}
            type="submit"
            variant={config.destructive ? "destructive" : "default"}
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

export function StaffManageDialog({
  staff,
  actorId,
  onClose,
}: {
  staff: AdminStaffListItem;
  actorId?: string | null;
  onClose: () => void;
}) {
  const [activeAction, setActiveAction] =
    useState<AdminStaffMutationAction | null>(null);

  if (activeAction) {
    return (
      <StaffControlDialog
        action={activeAction}
        key={activeAction}
        onClose={onClose}
        staff={staff}
      />
    );
  }

  return (
    <Modal
      description="Changes take effect immediately and are recorded in the admin audit trail."
      isOpen
      setIsOpen={(open) => {
        if (!open) onClose();
      }}
      title={`Manage ${staff.name}`}
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-border-soft bg-surface-subtle/50 p-4">
          <p className="truncate text-body font-semibold text-foreground">
            {staff.name}
          </p>
          <p className="break-all text-caption text-muted-foreground">
            {staff.email}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StaffRoleBadge role={staff.role} />
            <StaffStatusBadge suspended={staff.isSuspended} />
            <FlagBadge
              active={staff.twoFactorEnabled}
              activeLabel="2FA enabled"
              inactiveLabel="2FA not set up"
            />
          </div>
        </div>

        <div className="space-y-2">
          {STAFF_ACTIONS.map((action) => {
            const config = ADMIN_STAFF_CONTROLS[action];
            const availability = staffActionAvailability(action, staff, actorId);
            if (!availability.visible) return null;
            return (
              <div className="space-y-1" key={action}>
                <Button
                  className="h-11 w-full justify-start rounded-full sm:w-auto"
                  disabled={availability.disabled}
                  onClick={() => setActiveAction(action)}
                  type="button"
                  variant={config.destructive ? "destructive" : "outline"}
                >
                  {config.submitLabel}
                </Button>
                {availability.disabled && availability.reason && (
                  <p className="text-caption text-muted-foreground">
                    {availability.reason}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex justify-end pt-1">
          <Button
            className="h-11 w-full rounded-full sm:w-auto"
            onClick={onClose}
            type="button"
            variant="outline"
          >
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}
