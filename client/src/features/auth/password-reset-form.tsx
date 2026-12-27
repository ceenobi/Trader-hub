import ActionBtn from "@/components/ui/actionBtn";
import { FormBox } from "@/components/ui/formbox";
import { api } from "@/lib/api";
import { resetPasswordSchema } from "@/lib/validations";
import { queryClient } from "@/lib/utils";
import type { ResetPasswordResponse } from "@/types";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import z from "zod";
import { Check } from "lucide-react";

const ResetPasswordSchema = resetPasswordSchema
  .extend({
    confirmPassword: z
      .string({ message: "Complete this field to continue" })
      .min(8, {
        message: "Password must be at least 8 characters long",
      }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Password and Confirm password are not a match",
    path: ["confirmPassword"],
  });

/** Shared password reset form for the trader app and the admin portal. */
export function PasswordResetForm({ successPath }: { successPath: string }) {
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [isConfirm, setIsConfirm] = useState<boolean>(false);
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() || "";
  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof ResetPasswordSchema>>({
    resolver: zodResolver(ResetPasswordSchema),
    mode: "onChange",
  });
  const password = useWatch({ control, name: "password", defaultValue: "" });
  const passwordRules = [
    { label: "8+ characters", valid: password.length >= 8 },
    { label: "An uppercase letter", valid: /[A-Z]/.test(password) },
    { label: "A lowercase letter", valid: /[a-z]/.test(password) },
    {
      label: "A special character",
      valid: /[!@#$%^&*(),.?":{}|<>]/.test(password),
    },
    { label: "A number", valid: /\d/.test(password) },
  ];
  const passedRules = passwordRules.filter((rule) => rule.valid).length;
  const passwordStrength =
    password.length === 0
      ? ""
      : passedRules === passwordRules.length
        ? "Strong"
        : passedRules >= 3
          ? "Good"
          : passedRules >= 2
            ? "Fair"
            : "Weak";
  const navigate = useNavigate();

  const mutation = useMutation({
    mutationFn: (data: z.infer<typeof ResetPasswordSchema>) => {
      return api.post<ResetPasswordResponse["body"]>(
        `/auth/reset-password?token=${encodeURIComponent(token)}`,
        data,
      );
    },
    onSuccess: (res) => {
      // The server revoked every session for this account, so drop the cached
      // session before routing; otherwise login guards bounce the browser
      // back into the signed-in shell using the stale session snapshot.
      queryClient.setQueryData(["session"], null);
      toast.success(res.message || "Password reset successful");
      navigate(successPath, { replace: true });
    },
    onError: (err) => {
      if (import.meta.env.DEV) console.error("err", err);
      toast.error(err.message);
    },
  });

  const onSubmit = (data: z.infer<typeof ResetPasswordSchema>) => {
    mutation.mutate(data);
  };

  return (
    <div className="w-full text-start">
      <h1 className="text-heading font-semibold text-mainBlack">
        Set a new password
      </h1>
      <p className="mt-1 text-body text-ink-500">
        Choose a new password for your account.
      </p>
      <div className="mt-6 text-start">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <FormBox
            label="New Password"
            type="password"
            placeholder="********"
            id="password"
            register={register}
            errors={errors?.password}
            name="password"
            isVisible={isVisible}
            setIsVisible={setIsVisible}
          />
          <div className="space-y-2">
            <div className="flex items-center gap-4">
              <div
                className="flex flex-1 gap-2"
                role="meter"
                aria-label="Password strength"
                aria-valuemin={0}
                aria-valuemax={passwordRules.length}
                aria-valuenow={passedRules}
              >
                {passwordRules.map((rule) => (
                  <div
                    key={rule.label}
                    className={`h-2 flex-1 rounded-full transition-colors ${
                      rule.valid ? "bg-primary" : "bg-border-soft"
                    }`}
                  />
                ))}
              </div>
              <span className="min-w-12 text-body font-semibold text-mainGreen">
                {passwordStrength}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {passwordRules.map((rule) => (
                <span
                  key={rule.label}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-caption font-semibold transition-colors ${
                    rule.valid
                      ? "bg-mainGreen/10 text-mainGreen"
                      : "bg-surface-subtle text-ink-500"
                  }`}
                >
                  <Check aria-hidden="true" className="size-4" />
                  {rule.label}
                </span>
              ))}
            </div>
          </div>
          <FormBox
            label="Confirm Password"
            type="password"
            placeholder="Type new password again"
            id="confirmPassword"
            register={register}
            errors={errors?.confirmPassword}
            name="confirmPassword"
            isVisible={isConfirm}
            setIsVisible={setIsConfirm}
          />
          <ActionBtn
            text="Set new password"
            type="submit"
            loading={mutation.isPending}
            className="h-11 w-full rounded-full bg-primary text-primary-foreground text-body hover:bg-primary/90"
          />
        </form>
      </div>
    </div>
  );
}
