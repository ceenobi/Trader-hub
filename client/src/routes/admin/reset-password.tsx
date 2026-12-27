import { KeyRound } from "lucide-react";
import { useSearchParams } from "react-router";
import { ButtonLink } from "@/components/ui/button-link";
import { PasswordResetForm } from "@/features/auth/password-reset-form";
import { AdminAuthShell } from "./auth-shell";

export default function AdminResetPassword() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim();

  if (!token) {
    return (
      <AdminAuthShell>
        <span className="grid size-12 place-items-center rounded-2xl bg-lime text-lime-ink">
          <KeyRound aria-hidden="true" className="size-5" />
        </span>
        <p className="mt-4 text-caption font-semibold uppercase tracking-[0.14em] text-status-healthy">
          Staff recovery
        </p>
        <h1 className="mt-2 font-heading text-heading font-bold tracking-tight text-foreground">
          Reset link missing
        </h1>
        <p className="mt-2 text-body leading-6 text-muted-foreground">
          Open the reset link from your email, or request a new one.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink
            className="h-11 rounded-xl px-5 text-body"
            to="/admin/forgot-password"
          >
            Request a new link
          </ButtonLink>
          <ButtonLink
            className="h-11 rounded-xl px-5 text-body"
            to="/admin/login"
            variant="outline"
          >
            Back to admin sign in
          </ButtonLink>
        </div>
      </AdminAuthShell>
    );
  }

  return (
    <AdminAuthShell>
      <PasswordResetForm successPath="/admin/login" />
    </AdminAuthShell>
  );
}
