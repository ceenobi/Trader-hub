import { useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import QRCode from "react-qr-code";
import {
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import {
  getErrorMessage,
  isStaffSession,
  safeAdminRedirect,
  totpSecretFromUri,
} from "@/lib/admin";
import {
  adminSetupPasswordSchema,
  adminTwoFactorCodeSchema,
} from "@/lib/validations";
import { queryClient } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import type { EnableTwoFactorResponse } from "@/types";
import { AdminAlertBanner } from "@/features/admin/components";

type SetupState = {
  totpURI: string;
  secret: string;
  backupCodes: string[];
};

function Header({ onSignOut, signingOut }: { onSignOut: () => void; signingOut: boolean }) {
  return (
    <header className="border-b border-chrome-border bg-ink-950 text-chrome-text">
      <div className="mx-auto flex h-16 w-full max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-lime text-lime-ink">
            <ShieldCheck aria-hidden="true" className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="font-heading text-base font-bold leading-5 tracking-tight text-white">
              Ownashop Admin
            </p>
            <p className="text-caption text-chrome-muted">
              Two-factor enrollment
            </p>
          </div>
        </div>
        <Button
          className="h-11 rounded-xl text-chrome-text hover:bg-chrome-raised hover:text-white"
          disabled={signingOut}
          onClick={onSignOut}
          type="button"
          variant="ghost"
        >
          {signingOut ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <LogOut aria-hidden="true" />
          )}
          Sign out
        </Button>
      </div>
    </header>
  );
}

export default function AdminSetupTwoFactor() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const destination = safeAdminRedirect(searchParams.get("redirectTo"));

  const sessionQuery = useQuery(getSessionQuery());
  const session = sessionQuery.data;

  const enableForm = useForm<z.infer<typeof adminSetupPasswordSchema>>({
    resolver: zodResolver(adminSetupPasswordSchema),
    defaultValues: { password: "" },
  });
  const codeForm = useForm<z.infer<typeof adminTwoFactorCodeSchema>>({
    resolver: zodResolver(adminTwoFactorCodeSchema),
    defaultValues: { code: "" },
  });

  const signOutMutation = useMutation({
    mutationFn: () => api.post("/auth/logout", {}),
    onSuccess: () => {
      queryClient.clear();
      toast.success("Signed out.");
      navigate("/admin/login", { replace: true });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  useEffect(() => {
    if (!session) return;
    if (!isStaffSession(session)) {
      navigate("/dashboard", { replace: true });
      return;
    }
    // Already enrolled (for example after a confirm that finished loading in
    // another tab) - this page has nothing left to ask.
    if (session.twoFactorEnabled === true) {
      navigate(destination, { replace: true });
    }
  }, [destination, navigate, session]);

  const enableMutation = useMutation({
    mutationFn: async (values: z.infer<typeof adminSetupPasswordSchema>) => {
      const response = await api.post<EnableTwoFactorResponse["body"]>(
        "/auth/2fa/enable",
        values,
      );
      return {
        totpURI: response.body.totpURI,
        secret: totpSecretFromUri(response.body.totpURI),
        backupCodes: response.body.backupCodes,
      } satisfies SetupState;
    },
    onSuccess: (setup) => {
      enableForm.reset();
      // The setup state is held by the mutation data so the form stays
      // declarative and a failed confirm can retry without re-enabling.
      toast.success("Scan the QR code, save your backup codes, then confirm.");
      void setup;
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const setup = enableMutation.data ?? null;

  const confirmMutation = useMutation({
    mutationFn: (values: z.infer<typeof adminTwoFactorCodeSchema>) =>
      api.post("/auth/2fa/confirm", values),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ["session"] });
      try {
        await queryClient.fetchQuery(getSessionQuery());
      } catch {
        // The server has already enabled 2FA; the guard will refetch on the
        // next navigation if this refresh fails.
      }
      codeForm.reset();
      toast.success("Two-factor authentication is on.");
      navigate(destination, { replace: true });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  if (sessionQuery.isPending) {
    return (
      <div className="min-h-svh bg-ink-950">
        <Header
          onSignOut={() => signOutMutation.mutate()}
          signingOut={signOutMutation.isPending}
        />
        <main className="mx-auto max-w-xl px-4 py-10">
          <div
            aria-label="Loading two-factor enrollment"
            className="space-y-4 rounded-2xl border border-border-soft bg-card p-6 shadow-card"
            role="status"
          >
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        </main>
      </div>
    );
  }

  if (sessionQuery.isError) {
    return (
      <div className="min-h-svh bg-ink-950">
        <Header
          onSignOut={() => signOutMutation.mutate()}
          signingOut={signOutMutation.isPending}
        />
        <main className="mx-auto max-w-xl px-4 py-10">
          <AdminAlertBanner
            message={getErrorMessage(
              sessionQuery.error,
              "Your session could not be loaded.",
            )}
          />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              className="h-11 rounded-xl"
              onClick={() => void sessionQuery.refetch()}
              type="button"
              variant="outline"
            >
              <RefreshCw aria-hidden="true" />
              Retry
            </Button>
            <Button
              className="h-11 rounded-xl"
              onClick={() => signOutMutation.mutate()}
              type="button"
              variant="ghost"
            >
              Sign out
            </Button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-svh bg-ink-950">
      <Header
        onSignOut={() => signOutMutation.mutate()}
        signingOut={signOutMutation.isPending}
      />
      <main className="px-4 py-8 sm:px-6 sm:py-12">
        <div className="mx-auto w-full max-w-xl">
          <section className="rounded-2xl border border-border-soft bg-background p-5 shadow-overlay sm:p-8">
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-lime text-lime-ink">
                <KeyRound aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0">
                <h1 className="font-heading text-heading font-bold tracking-tight text-foreground">
                  Secure your admin account
                </h1>
                <p className="mt-1 text-body leading-6 text-muted-foreground">
                  {session?.email
                    ? `Signed in as ${session.email}. `
                    : ""}
                  Admin tools stay locked until two-factor authentication is
                  switched on.
                </p>
              </div>
            </div>

            {!setup ? (
              <div className="mt-6">
                <form
                  className="space-y-4"
                  onSubmit={enableForm.handleSubmit((values) =>
                    enableMutation.mutate(values),
                  )}
                >
                  <div className="space-y-1.5">
                    <label
                      className="text-caption font-medium text-muted-foreground"
                      htmlFor="admin-2fa-password"
                    >
                      Confirm your password
                    </label>
                    <Input
                      autoComplete="current-password"
                      className="h-12 rounded-xl bg-card"
                      id="admin-2fa-password"
                      placeholder="Your password"
                      type="password"
                      aria-invalid={
                        enableForm.formState.errors.password
                          ? true
                          : undefined
                      }
                      aria-describedby={
                        enableForm.formState.errors.password
                          ? "admin-2fa-password-error"
                          : undefined
                      }
                      {...enableForm.register("password")}
                    />
                    {enableForm.formState.errors.password?.message && (
                      <p
                        className="text-caption text-destructive"
                        id="admin-2fa-password-error"
                      >
                        {String(
                          enableForm.formState.errors.password.message,
                        )}
                      </p>
                    )}
                  </div>

                  {enableMutation.isError && (
                    <AdminAlertBanner
                      message={getErrorMessage(
                        enableMutation.error,
                        "Could not start two-factor setup.",
                      )}
                    />
                  )}

                  <Button
                    className="h-12 w-full rounded-xl text-body"
                    disabled={enableMutation.isPending}
                    type="submit"
                  >
                    {enableMutation.isPending && (
                      <Loader2
                        aria-hidden="true"
                        className="animate-spin"
                      />
                    )}
                    {enableMutation.isPending
                      ? "Setting up…"
                      : enableMutation.isError
                        ? "Retry setup"
                        : "Set up authenticator app"}
                  </Button>
                </form>

                <p className="mt-4 text-caption leading-5 text-muted-foreground">
                  You will need an authenticator app such as Google
                  Authenticator, 1Password or Authy.
                </p>
              </div>
            ) : (
              <div className="mt-6 space-y-6">
                <div className="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
                  <div className="flex flex-col items-center gap-2">
                    <p className="text-caption font-medium text-muted-foreground">
                      1. Scan this QR code
                    </p>
                    <div className="rounded-2xl bg-white p-3 shadow-card">
                      <QRCode size={168} value={setup.totpURI} />
                    </div>
                  </div>
                  <div className="min-w-0 space-y-3">
                    <div>
                      <p className="text-caption font-medium text-muted-foreground">
                        Or enter this secret manually
                      </p>
                      <p className="mt-1 break-all rounded-xl border border-border-soft bg-surface-subtle px-3 py-2 font-mono text-body tracking-wider text-foreground">
                        {setup.secret}
                      </p>
                    </div>
                    <div className="rounded-xl border border-status-low/30 bg-surface-warm p-3">
                      <p className="text-caption font-semibold text-warm-ink">
                        2. Save your backup codes now
                      </p>
                      <p className="mt-1 text-micro leading-5 text-warm-ink">
                        Each code works once. They are shown only at setup.
                      </p>
                      <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-caption text-warm-ink">
                        {setup.backupCodes.map((backupCode) => (
                          <span key={backupCode}>{backupCode}</span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <form
                  className="space-y-4 border-t border-border-soft pt-5"
                  onSubmit={codeForm.handleSubmit((values) =>
                    confirmMutation.mutate(values),
                  )}
                >
                  <div className="space-y-1.5">
                    <label
                      className="text-caption font-medium text-muted-foreground"
                      htmlFor="admin-2fa-confirm"
                    >
                      3. Enter the 6-digit code from your app
                    </label>
                    <Input
                      autoComplete="one-time-code"
                      className="h-14 rounded-xl bg-card text-center text-title tracking-[0.3em] tabular-nums"
                      id="admin-2fa-confirm"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="123456"
                      aria-invalid={
                        codeForm.formState.errors.code ? true : undefined
                      }
                      aria-describedby={
                        codeForm.formState.errors.code
                          ? "admin-2fa-confirm-error"
                          : undefined
                      }
                      {...codeForm.register("code")}
                    />
                    {codeForm.formState.errors.code?.message && (
                      <p
                        className="text-caption text-destructive"
                        id="admin-2fa-confirm-error"
                      >
                        {String(codeForm.formState.errors.code.message)}
                      </p>
                    )}
                  </div>

                  {confirmMutation.isError && (
                    <AdminAlertBanner
                      message={getErrorMessage(
                        confirmMutation.error,
                        "That code could not be verified.",
                      )}
                    />
                  )}

                  <Button
                    className="h-12 w-full rounded-xl text-body"
                    disabled={confirmMutation.isPending}
                    type="submit"
                  >
                    {confirmMutation.isPending && (
                      <Loader2 aria-hidden="true" className="animate-spin" />
                    )}
                    {confirmMutation.isPending
                      ? "Confirming…"
                      : confirmMutation.isError
                        ? "Retry confirmation"
                        : "Confirm and open admin"}
                  </Button>
                </form>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-soft pt-4">
                  <p className="text-caption text-muted-foreground">
                    Trouble verifying? Re-submit a fresh code or sign out and
                    start again.
                  </p>
                  <Button
                    className="h-11 rounded-xl"
                    disabled={signOutMutation.isPending}
                    onClick={() => signOutMutation.mutate()}
                    type="button"
                    variant="outline"
                  >
                    <LogOut aria-hidden="true" />
                    Sign out
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
