import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import {
  adminBackupCodeSchema,
  adminTwoFactorCodeSchema,
  loginSchema,
} from "@/lib/validations";
import {
  ADMIN_ACCESS_DENIED_MESSAGE,
  getErrorMessage,
  isStaffSession,
  safeAdminRedirect,
} from "@/lib/admin";
import { cn, queryClient } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type { AuthResponse } from "@/types";
import { AdminAlertBanner } from "@/features/admin/components";

const maskEmail = (email: string): string => {
  const [name, domain] = email.split("@");
  if (!domain || !name) return email;
  return `${name.slice(0, 2)}${"*".repeat(Math.max(1, name.length - 2))}@${domain}`;
};

function BrandPanel() {
  return (
    <aside className="flex flex-col justify-between gap-10 bg-ink-950 p-6 text-chrome-text sm:p-10">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-lime text-lime-ink">
          <ShieldCheck aria-hidden="true" className="size-5" />
        </span>
        <div>
          <p className="font-heading text-lg font-bold leading-6 tracking-tight text-white">
            Ownashop
          </p>
          <p className="text-caption text-chrome-muted">Admin console</p>
        </div>
      </div>

      <div className="hidden max-w-md lg:block">
        <p className="text-caption font-semibold uppercase tracking-[0.14em] text-lime">
          Staff access
        </p>
        <h2 className="mt-3 font-heading text-display-lg font-bold leading-tight tracking-tight text-white">
          Support with a clear paper trail.
        </h2>
        <p className="mt-4 text-body-lg leading-7 text-chrome-text">
          Visibility into businesses, subscriptions, payments, operations and
          audit history. Super admins can change a business&apos;s standing or
          online-payments state. Every screen and change is recorded.
        </p>
      </div>

      <p className="hidden text-micro leading-5 text-chrome-muted lg:block">
        Authorised Ownashop staff only. Suspension and online-payment changes
        are restricted to super admins and recorded in the audit trail.
      </p>
    </aside>
  );
}

function TwoFactorForm({
  useBackupCode,
  twoFactorMethod,
  pendingEmail,
  verifying,
  sendingCode,
  cooldown,
  onVerify,
  onSendCode,
  onToggleBackup,
  onBack,
}: {
  useBackupCode: boolean;
  twoFactorMethod: "totp" | "otp";
  pendingEmail: string;
  verifying: boolean;
  sendingCode: boolean;
  cooldown: number;
  onVerify: (code: string) => Promise<void>;
  onSendCode: () => Promise<void>;
  onToggleBackup: () => void;
  onBack: () => void;
}) {
  const schema = useBackupCode
    ? adminBackupCodeSchema
    : adminTwoFactorCodeSchema;
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { code: "" },
  });

  const description = useBackupCode
    ? "Enter one of the backup codes you saved when you set up two-factor authentication."
    : twoFactorMethod === "otp"
      ? `We emailed a 6-digit code to ${pendingEmail ? maskEmail(pendingEmail) : "your email"}. It expires in 15 minutes.`
      : "Enter the 6-digit code from your authenticator app.";

  return (
    <div>
      <span className="grid size-12 place-items-center rounded-2xl bg-lime text-lime-ink">
        <LockKeyhole aria-hidden="true" className="size-5" />
      </span>
      <h1 className="mt-4 font-heading text-heading font-bold tracking-tight text-foreground">
        Second-factor check
      </h1>
      <p className="mt-2 text-body leading-6 text-muted-foreground">
        {description}
      </p>

      <form
        className="mt-6 space-y-4"
        onSubmit={handleSubmit(async (values) => onVerify(values.code))}
      >
        <div className="space-y-1.5">
          <label
            className="text-caption font-medium text-muted-foreground"
            htmlFor="admin-two-factor-code"
          >
            {useBackupCode ? "Backup code" : "Authentication code"}
          </label>
          <Input
            autoComplete="one-time-code"
            autoFocus
            className={cn(
              "h-14 rounded-xl bg-card px-4 text-center text-title tabular-nums",
              !useBackupCode && "tracking-[0.3em]",
            )}
            id="admin-two-factor-code"
            inputMode={useBackupCode ? "text" : "numeric"}
            maxLength={useBackupCode ? 40 : 6}
            placeholder={useBackupCode ? "abcd-1234" : "123456"}
            aria-invalid={errors.code ? true : undefined}
            aria-describedby={
              errors.code ? "admin-two-factor-code-error" : undefined
            }
            {...register("code")}
          />
          {errors.code?.message && (
            <p
              className="text-caption text-destructive"
              id="admin-two-factor-code-error"
            >
              {String(errors.code.message)}
            </p>
          )}
        </div>

        <Button
          className="h-12 w-full rounded-xl text-body"
          disabled={verifying}
          type="submit"
        >
          {verifying && <Loader2 aria-hidden="true" className="animate-spin" />}
          {verifying ? "Verifying…" : "Verify and sign in"}
        </Button>
      </form>

      <div className="mt-4 flex flex-col items-center gap-1">
        {!useBackupCode && (
          <button
            className="min-h-11 w-full text-center text-caption font-medium text-foreground underline underline-offset-4 disabled:opacity-50"
            disabled={sendingCode || cooldown > 0}
            onClick={() => void onSendCode()}
            type="button"
          >
            {sendingCode
              ? "Sending…"
              : cooldown > 0
                ? `Resend available in ${cooldown}s`
                : twoFactorMethod === "otp"
                  ? "Resend the code to my email"
                  : "Email me a code instead"}
          </button>
        )}
        <button
          className="min-h-11 w-full text-center text-caption font-medium text-muted-foreground underline underline-offset-4"
          onClick={onToggleBackup}
          type="button"
        >
          {useBackupCode
            ? "Use an authenticator or email code instead"
            : "Use a backup code instead"}
        </button>
        <button
          className="inline-flex min-h-11 items-center justify-center gap-1.5 px-2 text-caption font-medium text-muted-foreground hover:text-foreground"
          onClick={onBack}
          type="button"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          Back to login
        </button>
      </div>
    </div>
  );
}

export default function AdminLogin() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [twoFactorMethod, setTwoFactorMethod] = useState<"totp" | "otp">(
    "totp",
  );
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [pendingEmail, setPendingEmail] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [sendingCode, setSendingCode] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const redirectTo = searchParams.get("redirectTo");

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    mode: "onTouched",
    defaultValues: { identifier: "", password: "" },
  });

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function sendEmailCode() {
    setSendingCode(true);
    try {
      const response = await api.post<{ message: string }>(
        "/auth/2fa/send-otp",
        {},
      );
      setTwoFactorMethod("otp");
      setCooldown(30);
      toast.success(response.message || "Code sent.");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not send a code."));
    } finally {
      setSendingCode(false);
    }
  }

  /**
   * Resolves the freshly signed-in account. Non-staff accounts are signed
   * right back out so they can never retain an admin-portal session.
   */
  async function finishSignIn() {
    setFinishing(true);
    try {
      queryClient.removeQueries({ queryKey: ["session"] });
      const session = await queryClient.fetchQuery(getSessionQuery());
      if (!session) {
        toast.error(
          "Your session could not be verified. Try signing in again.",
        );
        return;
      }
      if (!isStaffSession(session)) {
        try {
          await api.post("/auth/logout", {});
        } catch {
          // Even if logout fails, clear local state and show no admin data.
        }
        queryClient.clear();
        setAccessDenied(true);
        setTwoFactorRequired(false);
        toast.error("This account does not have admin access.");
        return;
      }

      const destination = safeAdminRedirect(redirectTo);
      if (session.twoFactorEnabled !== true) {
        toast.info("Set up two-factor authentication to continue.");
        navigate(
          `/admin/setup-2fa?redirectTo=${encodeURIComponent(destination)}`,
          { replace: true },
        );
        return;
      }
      toast.success("Signed in.");
      navigate(destination, { replace: true });
    } catch (error) {
      toast.error(
        getErrorMessage(error, "Could not verify your session. Try again."),
      );
    } finally {
      setFinishing(false);
    }
  }

  const loginMutation = useMutation({
    mutationFn: (values: z.infer<typeof loginSchema>) =>
      api.post<AuthResponse["body"]>("/auth/login", {
        ...values,
        portal: "admin",
      }),
    onSuccess: (response, values) => {
      if (!response.body.twoFactorRequired) {
        void finishSignIn();
        return;
      }
      const methods = response.body.twoFactorMethods ?? ["totp"];
      const method = methods.includes("totp") ? "totp" : "otp";
      setPendingEmail(values.identifier.includes("@") ? values.identifier : "");
      setTwoFactorMethod(method);
      setTwoFactorRequired(true);
      toast.info("Enter your second-factor code to finish signing in.");
      if (method === "otp") void sendEmailCode();
    },
    onError: (error) => {
      if (
        error instanceof ApiError &&
        error.status === 403 &&
        error.message === ADMIN_ACCESS_DENIED_MESSAGE
      ) {
        setAccessDenied(true);
        toast.error("This account does not have admin access.");
        return;
      }
      toast.error(getErrorMessage(error));
    },
  });

  async function verifyTwoFactor(code: string) {
    setVerifying(true);
    try {
      if (useBackupCode) {
        await api.post("/auth/2fa/verify-backup", { code: code.trim() });
      } else {
        await api.post("/auth/2fa/verify-login", {
          code: code.trim(),
          method: twoFactorMethod,
        });
      }
      await finishSignIn();
    } catch (error) {
      toast.error(getErrorMessage(error, "That code is wrong."));
      setVerifying(false);
    }
  }

  const busy = loginMutation.isPending || finishing;

  return (
    <div className="min-h-svh bg-ink-950 lg:grid lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
      <BrandPanel />
      <main className="flex min-h-[calc(100svh-10rem)] items-center bg-background px-4 py-10 sm:px-8 lg:min-h-svh">
        <div className="mx-auto w-full max-w-md">
          {twoFactorRequired ? (
            <TwoFactorForm
              key={useBackupCode ? "backup" : "code"}
              cooldown={cooldown}
              onBack={() => {
                setTwoFactorRequired(false);
                setUseBackupCode(false);
                setCooldown(0);
              }}
              onSendCode={sendEmailCode}
              onToggleBackup={() => setUseBackupCode((value) => !value)}
              onVerify={verifyTwoFactor}
              pendingEmail={pendingEmail}
              sendingCode={sendingCode}
              twoFactorMethod={twoFactorMethod}
              useBackupCode={useBackupCode}
              verifying={verifying || finishing}
            />
          ) : (
            <>
              <p className="text-caption font-semibold uppercase tracking-[0.14em] text-status-healthy">
                Staff sign in
              </p>
              <h1 className="mt-2 font-heading text-heading font-bold tracking-tight text-foreground">
                Admin portal
              </h1>
              <p className="mt-2 text-body leading-6 text-muted-foreground">
                Use your Ownashop staff account. Trader accounts cannot access
                this portal.
              </p>

              {accessDenied && (
                <div className="mt-5">
                  <AdminAlertBanner message="This account does not have admin access." />
                </div>
              )}

              <form
                className="mt-6 space-y-4"
                onSubmit={handleSubmit((values) => {
                  setAccessDenied(false);
                  loginMutation.mutate(values);
                })}
              >
                <div className="space-y-1.5">
                  <label
                    className="text-caption font-medium text-muted-foreground"
                    htmlFor="admin-identifier"
                  >
                    Email or phone number
                  </label>
                  <Input
                    autoComplete="username"
                    className="h-12 rounded-xl bg-card"
                    id="admin-identifier"
                    placeholder="you@ownashop.com"
                    type="text"
                    aria-invalid={errors.identifier ? true : undefined}
                    aria-describedby={
                      errors.identifier ? "admin-identifier-error" : undefined
                    }
                    {...register("identifier")}
                  />
                  {errors.identifier?.message && (
                    <p
                      className="text-caption text-destructive"
                      id="admin-identifier-error"
                    >
                      {String(errors.identifier.message)}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    className="text-caption font-medium text-muted-foreground"
                    htmlFor="admin-password"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Input
                      autoComplete="current-password"
                      className="h-12 rounded-xl bg-card pr-12"
                      id="admin-password"
                      placeholder="Your password"
                      type={showPassword ? "text" : "password"}
                      aria-invalid={errors.password ? true : undefined}
                      aria-describedby={
                        errors.password ? "admin-password-error" : undefined
                      }
                      {...register("password")}
                    />
                    <button
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setShowPassword((value) => !value)}
                      type="button"
                    >
                      {showPassword ? (
                        <EyeOff aria-hidden="true" className="size-4" />
                      ) : (
                        <Eye aria-hidden="true" className="size-4" />
                      )}
                    </button>
                  </div>
                  {errors.password?.message && (
                    <p
                      className="text-caption text-destructive"
                      id="admin-password-error"
                    >
                      {String(errors.password.message)}
                    </p>
                  )}
                </div>

                <Button
                  className="h-12 w-full rounded-xl text-body"
                  disabled={busy}
                  type="submit"
                >
                  {busy && (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  )}
                  {busy ? "Signing in…" : "Sign in to admin"}
                </Button>
              </form>

              <div className="mt-6 flex items-start gap-3 rounded-2xl border border-border-soft bg-card p-4 shadow-card">
                <span
                  aria-hidden="true"
                  className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-subtle text-muted-foreground"
                >
                  <LockKeyhole className="size-4" />
                </span>
                <p className="text-caption leading-5 text-muted-foreground">
                  Admin accounts always require two-factor authentication.
                  Every page read is logged in the audit trail.
                </p>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
