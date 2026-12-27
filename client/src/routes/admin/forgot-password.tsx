import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { z } from "zod";
import { ArrowLeft, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/admin";
import { forgotPasswordSchema } from "@/lib/validations";
import type { ForgotPasswordResponse } from "@/types";
import { AdminAuthShell } from "./auth-shell";

export default function AdminForgotPassword() {
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof forgotPasswordSchema>>({
    resolver: zodResolver(forgotPasswordSchema),
    mode: "onTouched",
    defaultValues: { email: "" },
  });

  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof forgotPasswordSchema>) =>
      api.post<ForgotPasswordResponse["body"]>("/auth/forgot-password", {
        email: values.email,
        portal: "admin",
      }),
    onMutate: () => setSent(false),
    onSuccess: (response) => {
      setSent(true);
      toast.success(response.message);
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Could not request a reset link."));
    },
  });

  return (
    <AdminAuthShell>
      <span className="grid size-12 place-items-center rounded-2xl bg-lime text-lime-ink">
        <KeyRound aria-hidden="true" className="size-5" />
      </span>
      <p className="mt-4 text-caption font-semibold uppercase tracking-[0.14em] text-status-healthy">
        Staff recovery
      </p>
      <h1 className="mt-2 font-heading text-heading font-bold tracking-tight text-foreground">
        Forgot your password?
      </h1>
      <p className="mt-2 text-body leading-6 text-muted-foreground">
        Enter the email on your Ownashop staff account. If it is eligible for
        admin access, we&apos;ll send a reset link. Trader accounts should use
        the trader login instead.
      </p>

      {sent && (
        <div
          className="mt-5 rounded-xl border border-status-healthy/30 bg-status-healthy-bg px-4 py-3 text-body text-status-healthy"
          role="status"
        >
          If that email belongs to an eligible staff account, a reset link is on
          its way. The link expires in 15 minutes.
        </div>
      )}

      <form
        className="mt-6 space-y-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        <div className="space-y-1.5">
          <label
            className="text-caption font-medium text-muted-foreground"
            htmlFor="admin-recovery-email"
          >
            Staff email
          </label>
          <Input
            autoComplete="email"
            className="h-12 rounded-xl bg-card"
            id="admin-recovery-email"
            placeholder="you@ownashop.com"
            type="email"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={
              errors.email ? "admin-recovery-email-error" : undefined
            }
            {...register("email")}
          />
          {errors.email?.message && (
            <p
              className="text-caption text-destructive"
              id="admin-recovery-email-error"
            >
              {String(errors.email.message)}
            </p>
          )}
        </div>

        <Button
          className="h-12 w-full rounded-xl text-body"
          disabled={mutation.isPending}
          type="submit"
        >
          {mutation.isPending && (
            <Loader2 aria-hidden="true" className="animate-spin" />
          )}
          {mutation.isPending ? "Sending…" : "Send reset link"}
        </Button>
      </form>

      <Link
        className="mt-6 inline-flex min-h-11 items-center gap-1.5 text-caption font-medium text-muted-foreground hover:text-foreground"
        to="/admin/login"
      >
        <ArrowLeft aria-hidden="true" className="size-3.5" />
        Back to admin sign in
      </Link>
    </AdminAuthShell>
  );
}
