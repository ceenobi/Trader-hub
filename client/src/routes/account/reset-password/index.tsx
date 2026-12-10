import ActionBtn from "@/components/ui/actionBtn";
import { FormBox } from "@/components/ui/formbox";
import { api } from "@/lib/api";
import { resetPasswordSchema } from "@/lib/validations";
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
export default function ResetPassword() {
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [isConfirm, setIsConfirm] = useState<boolean>(false);
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";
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
        `/auth/reset-password?token=${token}`,
        data,
      );
    },
    onSuccess: (res) => {
      if (res.success) {
        toast.success(res.message || "Password reset successful");
        navigate("/auth/login", { replace: true });
      }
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
    <div className="flex flex-col w-full max-w-200 mx-auto p-4 text-start">
      <h1 className="text-[34px] font-bold text-mainBlack">
        Set a new password
      </h1>
      <p className="text-sm text-softGray font-semibold">
        Enter the code sent to your email, then choose a new password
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
                      rule.valid ? "bg-mainGreen" : "bg-gray-300"
                    }`}
                  />
                ))}
              </div>
              <span className="min-w-12 text-sm font-semibold text-mainGreen">
                {passwordStrength}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {passwordRules.map((rule) => (
                <span
                  key={rule.label}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-semibold transition-colors ${
                    rule.valid
                      ? "bg-mainGreen/10 text-mainGreen"
                      : "bg-gray-100 text-mainGray"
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
            className="rounded-full w-full h-12 text-base bg-mainGreen hover:bg-mainGreen/90"
          />
        </form>
      </div>
    </div>
  );
}
