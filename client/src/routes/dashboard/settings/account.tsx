import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import QRCode from "react-qr-code";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Download,
  KeyRound,
  Loader2,
  Monitor,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import type z from "zod";
import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { FormBox } from "@/components/ui/formbox";
import { Input } from "@/components/ui/input";
import Modal from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/constants";
import { clearOfflineDeviceData } from "@/lib/offline-db";
import { formatRelativeTime, queryClient } from "@/lib/utils";
import { deleteAccountSchema } from "@/lib/validations";
import { getSessionQuery } from "@/middlewares/auth";
import type {
  AccountExport,
  DeleteAccountResponse,
  EnableTwoFactorResponse,
  ForgotPasswordResponse,
  SessionListResponse,
} from "@/types";

type DeleteAccountFormData = z.infer<typeof deleteAccountSchema>;

const downloadJson = (data: AccountExport) => {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `ownashop-account-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

const deviceLabel = (userAgent?: string | null): string => {
  if (!userAgent) return "Unknown device";
  if (/android/i.test(userAgent)) return "Android device";
  if (/iphone|ipad/i.test(userAgent)) return "iPhone or iPad";
  if (/edg\//i.test(userAgent)) return "Microsoft Edge";
  if (/chrome/i.test(userAgent)) return "Chrome";
  if (/firefox/i.test(userAgent)) return "Firefox";
  if (/safari/i.test(userAgent)) return "Safari";
  return "Browser";
};

const secretFromUri = (uri: string): string =>
  new URL(uri.replace(/^otpauth:/, "http:")).searchParams.get("secret") ?? uri;

export default function AccountSecuritySettings() {
  const navigate = useNavigate();
  const sessionQuery = useQuery(getSessionQuery());
  const session = sessionQuery.data;
  const [resetOpen, setResetOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Profile: drafts start null and fall back to the loaded session, so no
  // setState-in-effect is needed when the session arrives.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [phoneDraft, setPhoneDraft] = useState<string | null>(null);
  const name = nameDraft ?? session?.name ?? "";
  const phone = phoneDraft ?? session?.phone ?? "";
  const saveProfile = useMutation({
    mutationFn: () =>
      api.patch("/auth/profile", {
        ...(name !== session?.name && { name }),
        ...(phone !== (session?.phone ?? "") && { phone }),
      }),
    onSuccess: async () => {
      toast.success("Profile updated.");
      setNameDraft(null);
      setPhoneDraft(null);
      await queryClient.invalidateQueries({ queryKey: ["session"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  // Two-factor
  const twoFactorEnabled = session?.twoFactorEnabled ?? false;
  const [twoFactorOpen, setTwoFactorOpen] = useState(false);
  const [twoFactorPassword, setTwoFactorPassword] = useState("");
  const [twoFactorSetup, setTwoFactorSetup] = useState<{
    totpURI: string;
    secret: string;
    backupCodes: string[];
  } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const startTwoFactor = async () => {
    setTwoFactorBusy(true);
    try {
      const response = await api.post<EnableTwoFactorResponse["body"]>(
        "/auth/2fa/enable",
        { password: twoFactorPassword },
      );
      setTwoFactorSetup({
        totpURI: response.body.totpURI,
        secret: secretFromUri(response.body.totpURI),
        backupCodes: response.body.backupCodes,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start 2FA.");
    } finally {
      setTwoFactorBusy(false);
    }
  };
  const confirmTwoFactor = async () => {    setTwoFactorBusy(true);
    try {
      await api.post("/auth/2fa/confirm", { code: twoFactorCode });
      toast.success("Two-factor authentication is on.");
      setTwoFactorOpen(false);
      setTwoFactorSetup(null);
      setTwoFactorPassword("");
      setTwoFactorCode("");
      await queryClient.invalidateQueries({ queryKey: ["session"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That code is wrong.");
    } finally {
      setTwoFactorBusy(false);
    }
  };
  const enableEmailCodes = async () => {
    setTwoFactorBusy(true);
    try {
      await api.post("/auth/2fa/enable-email", {
        password: twoFactorPassword,
      });
      toast.success("Email codes are on.");
      setTwoFactorOpen(false);
      setTwoFactorPassword("");
      await queryClient.invalidateQueries({ queryKey: ["session"] });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not enable email codes.",
      );
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const disableTwoFactor = async () => {
    setTwoFactorBusy(true);
    try {
      await api.post("/auth/2fa/disable", { password: twoFactorPassword });
      toast.success("Two-factor authentication is off.");
      setTwoFactorOpen(false);
      setTwoFactorPassword("");
      await queryClient.invalidateQueries({ queryKey: ["session"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not disable 2FA.");
    } finally {
      setTwoFactorBusy(false);
    }
  };

  // Sessions
  const sessionsQuery = useQuery({
    queryKey: ["auth", "sessions"],
    queryFn: () => api.get<SessionListResponse["body"]>("/auth/sessions"),
  });
  const revokeSession = useMutation({
    mutationFn: (id: string) => api.delete(`/auth/sessions/${encodeURIComponent(id)}`),
    onSuccess: async () => {
      toast.success("Session signed out.");
      await queryClient.invalidateQueries({ queryKey: ["auth", "sessions"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const revokeOthers = useMutation({
    mutationFn: () => api.post("/auth/sessions/revoke-others", {}),
    onSuccess: async () => {
      toast.success("Other devices signed out.");
      await queryClient.invalidateQueries({ queryKey: ["auth", "sessions"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<DeleteAccountFormData>({
    resolver: zodResolver(deleteAccountSchema),
    mode: "onChange",
    defaultValues: { password: "", confirmation: "" },
  });

  const sendResetLink = async () => {
    if (!session?.email) return;
    setSendingReset(true);
    try {
      const response = await api.post<ForgotPasswordResponse["body"]>(
        "/auth/forgot-password",
        { email: session.email },
      );
      toast.success(response.message);
      setResetOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not send the reset link.",
      );
    } finally {
      setSendingReset(false);
    }
  };

  const exportData = async () => {
    setExporting(true);
    try {
      const response = await api.get<AccountExport>("/auth/account/export");
      downloadJson(response.body);
      toast.success("Your data export is downloading.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not export your data.",
      );
    } finally {
      setExporting(false);
    }
  };

  const deleteAccount = async (values: DeleteAccountFormData) => {
    setDeleting(true);
    try {
      const response = await api.delete<DeleteAccountResponse["body"]>(
        "/auth/account",
        values,
      );
      toast.success(response.message);
      await clearOfflineDeviceData();
      queryClient.clear();
      navigate("/auth/login", { replace: true });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete the account.",
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
        <div>
          <h2 className="font-semibold text-mainBlack">Your profile</h2>
          <p className="mt-1 text-body text-softGray">
            Your name appears on invoices and receipts; your phone is how the
            team reaches you.
          </p>
        </div>
        {sessionQuery.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-56 max-w-full" />
          </div>
        ) : sessionQuery.isError || !session ? (
          <p className="text-body text-destructive" role="alert">
            Could not load your account details.
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm" htmlFor="profile-name">
                  Name
                </label>
                <Input
                  className="h-11 rounded-xl border-border-soft bg-card text-foreground dark:bg-white/5"
                  id="profile-name"
                  onChange={(event) => setNameDraft(event.currentTarget.value)}
                  value={name}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm" htmlFor="profile-phone">
                  Phone number
                </label>
                <Input
                  className="h-11 rounded-xl border-border-soft bg-card text-foreground dark:bg-white/5"
                  id="profile-phone"
                  onChange={(event) => setPhoneDraft(event.currentTarget.value)}
                  placeholder="+2348012345678"
                  value={phone}
                />
              </div>
            </div>
            <dl className="divide-y divide-border-soft text-body">
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-softGray">Email</dt>
                <dd className="flex min-w-0 items-center gap-2 text-right font-medium text-mainBlack">
                  <span className="truncate">{session.email}</span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-micro font-medium ${
                      session.emailVerified
                        ? "bg-status-healthy-bg text-status-healthy"
                        : "bg-status-low-bg text-status-low"
                    }`}
                  >
                    {session.emailVerified ? "Verified" : "Unverified"}
                  </span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-softGray">Role</dt>
                <dd className="text-right font-medium text-mainBlack">
                  {ROLE_LABELS[session.tenantRole]}
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button
                className="h-11 rounded-full"
                disabled={saveProfile.isPending}
                onClick={() => saveProfile.mutate()}
                type="button"
              >
                {saveProfile.isPending ? "Saving…" : "Save profile"}
              </Button>
              <Button
                className="h-11 rounded-full"
                onClick={() => setResetOpen(true)}
                type="button"
                variant="outline"
              >
                <KeyRound aria-hidden="true" />
                Reset password
              </Button>
            </div>
          </>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-mainBlack">Two-factor authentication</h2>
            <p className="mt-1 text-body text-softGray">
              {twoFactorEnabled
                ? "On: signing in also asks for a code from your authenticator app."
                : "Optional extra security: a code from your authenticator app after your password."}
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-micro font-medium ${
              twoFactorEnabled
                ? "bg-status-healthy-bg text-status-healthy"
                : "bg-surface-subtle text-softGray"
            }`}
          >
            {twoFactorEnabled ? "On" : "Off"}
          </span>
        </div>
        <Button
          className="h-11 rounded-full"
          onClick={() => setTwoFactorOpen(true)}
          type="button"
          variant="outline"
        >
          {twoFactorEnabled ? (
            <ShieldOff aria-hidden="true" />
          ) : (
            <ShieldCheck aria-hidden="true" />
          )}
          {twoFactorEnabled ? "Turn off 2FA" : "Set up 2FA"}
        </Button>
      </section>

      <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
        <div>
          <h2 className="font-semibold text-mainBlack">Signed-in devices</h2>
          <p className="mt-1 text-body text-softGray">
            Revoke anything you don’t recognise. Changing your password already signs out everywhere.
          </p>
        </div>
        {sessionsQuery.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : sessionsQuery.isError ? (
          <p className="text-body text-destructive" role="alert">
            Could not load your sessions.
          </p>
        ) : (
          <ul className="divide-y divide-border-soft">
            {(sessionsQuery.data?.body ?? []).map((item) => (
              <li className="flex items-center gap-3 py-3" key={item.id}>
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-subtle text-softGray">
                  <Monitor aria-hidden="true" className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-mainBlack">
                    {deviceLabel(item.userAgent)}
                    {item.current && (
                      <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-micro font-semibold text-mainGreen">
                        This device
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-softGray">
                    {item.ipAddress || "unknown IP"} · signed in{" "}
                    {formatRelativeTime(item.createdAt)}
                  </span>
                </span>
                {!item.current && (
                  <Button
                    className="h-9 shrink-0 rounded-full text-xs"
                    disabled={revokeSession.isPending}
                    onClick={() => revokeSession.mutate(item.id)}
                    type="button"
                    variant="outline"
                  >
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <Button
          className="h-11 rounded-full"
          disabled={revokeOthers.isPending}
          onClick={() => revokeOthers.mutate()}
          type="button"
          variant="outline"
        >
          <ShieldOff aria-hidden="true" />
          Sign out other devices
        </Button>
      </section>

      <section className="flex flex-wrap gap-2 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
        <Button
          className="h-11 rounded-full"
          disabled={exporting}
          onClick={() => void exportData()}
          type="button"
          variant="outline"
        >
          <Download aria-hidden="true" />
          {exporting ? "Preparing…" : "Download my data"}
        </Button>
        <Button
          className="h-11 rounded-full text-status-out"
          onClick={() => setDeleteOpen(true)}
          type="button"
          variant="outline"
        >
          <Trash2 aria-hidden="true" />
          Delete account
        </Button>
        <ButtonLink className="h-11 rounded-full" to="/team" variant="outline">
          Manage team access
        </ButtonLink>
      </section>

      <Modal
        description={`We will email a reset link to ${session?.email ?? "your email"}. For security, resetting the password signs you out of every device.`}
        isOpen={resetOpen}
        setIsOpen={setResetOpen}
        title="Reset your password?"
      >
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          <Button
            onClick={() => setResetOpen(false)}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <ActionBtn
            className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
            loading={sendingReset}
            text={sendingReset ? "Sending…" : "Send reset link"}
            onClick={() => void sendResetLink()}
          />
        </div>
      </Modal>

      <Modal
        description={
          twoFactorEnabled
            ? "Confirm your password to turn two-factor authentication off."
            : twoFactorSetup
              ? "Add the secret to your authenticator app, save the backup codes, then enter the 6-digit code it shows."
              : "Confirm your password to start setting up two-factor authentication."
        }
        isOpen={twoFactorOpen}
        setIsOpen={(open) => {
          setTwoFactorOpen(open);
          if (!open) {
            setTwoFactorSetup(null);
            setTwoFactorPassword("");
            setTwoFactorCode("");
          }
        }}
        title={twoFactorEnabled ? "Turn off 2FA" : "Set up 2FA"}
      >
        <div className="space-y-3 pt-4">
          {!twoFactorSetup && (
            <div>
              <label className="mb-1.5 block text-sm" htmlFor="two-factor-password">
                Password
              </label>
              <Input
                autoComplete="current-password"
                className="h-11 rounded-xl border-border-soft bg-card text-foreground dark:bg-white/5"
                id="two-factor-password"
                onChange={(event) => setTwoFactorPassword(event.currentTarget.value)}
                type="password"
                value={twoFactorPassword}
              />
            </div>
          )}
          {twoFactorSetup && (
            <>
              <div className="flex flex-col items-center rounded-xl bg-surface-subtle p-3 text-sm">
                <p className="text-xs text-softGray">Scan with your authenticator app</p>
                <div className="mt-2 rounded-lg bg-white p-2">
                  <QRCode size={160} value={twoFactorSetup.totpURI} />
                </div>
                <p className="mt-2 text-xs text-softGray">Or enter the secret manually</p>
                <p className="mt-1 break-all font-mono text-sm tracking-wider text-mainBlack">
                  {twoFactorSetup.secret}
                </p>
              </div>
              <div className="rounded-xl bg-amberLight p-3 text-sm">
                <p className="text-xs font-medium text-warm-ink">
                  Backup codes (each works once)
                </p>
                <div className="mt-1 grid grid-cols-2 gap-1 font-mono text-xs text-warm-ink">
                  {twoFactorSetup.backupCodes.map((backupCode) => (
                    <span key={backupCode}>{backupCode}</span>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-sm" htmlFor="two-factor-confirm">
                  6-digit code
                </label>
                <Input
                  autoComplete="one-time-code"
                  className="h-11 rounded-xl border-border-soft bg-card text-foreground dark:bg-white/5 tracking-[0.3em]"
                  id="two-factor-confirm"
                  inputMode="numeric"
                  maxLength={6}
                  onChange={(event) =>
                    setTwoFactorCode(
                      event.currentTarget.value.replace(/\D/g, "").slice(0, 6),
                    )
                  }
                  value={twoFactorCode}
                />
              </div>
            </>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              onClick={() => setTwoFactorOpen(false)}
              type="button"
              variant="outline"
            >
              Cancel
            </Button>
            {!twoFactorEnabled && !twoFactorSetup && (
              <Button
                className="rounded-full"
                disabled={twoFactorBusy || !twoFactorPassword}
                onClick={() => void enableEmailCodes()}
                type="button"
                variant="outline"
              >
                Email me a code instead
              </Button>
            )}
            <Button
              className="rounded-full"
              disabled={twoFactorBusy || !twoFactorPassword}
              onClick={() => {
                if (twoFactorEnabled) void disableTwoFactor();
                else if (twoFactorSetup) void confirmTwoFactor();
                else void startTwoFactor();
              }}
              type="button"
            >
              {twoFactorBusy && <Loader2 aria-hidden="true" className="animate-spin" />}
              {twoFactorEnabled
                ? "Turn off 2FA"
                : twoFactorSetup
                  ? "Confirm and turn on"
                  : "Continue"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        description="This permanently deletes your account and data. It cannot be undone. Owners must remove other active team members first."
        isOpen={deleteOpen}
        setIsOpen={setDeleteOpen}
        title="Delete your account?"
      >
        <form
          className="space-y-4 pt-4"
          noValidate
          onSubmit={handleSubmit(deleteAccount)}
        >
          <FormBox
            errors={errors.password}
            id="delete-password"
            label="Password"
            name="password"
            placeholder="Enter your password"
            register={register}
            type="password"
          />
          <FormBox
            errors={errors.confirmation}
            id="delete-confirmation"
            label="Type DELETE to confirm"
            name="confirmation"
            placeholder="DELETE"
            register={register}
            type="text"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              onClick={() => setDeleteOpen(false)}
              type="button"
              variant="outline"
            >
              Cancel
            </Button>
            <ActionBtn
              className="bg-status-out text-white hover:bg-status-out/90 dark:text-lime-ink"
              loading={deleting}
              text={deleting ? "Deleting…" : "Delete account"}
              type="submit"
              variant="destructive"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
