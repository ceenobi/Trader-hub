import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import { api } from "@/lib/api";
import { track } from "@/lib/analytics";
import { resendOtpSchema, verifyEmailSchema } from "@/lib/validations";
import { queryClient } from "@/lib/utils";
import type { ResendOtpResponse, VerifyEmailResponse } from "@/types";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";

export default function Verify() {
  const [searchParams] = useSearchParams();
  const email = searchParams.get("email") || "";
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<z.infer<typeof verifyEmailSchema>>({
    resolver: zodResolver(verifyEmailSchema),
    mode: "onChange",
  });
  const navigate = useNavigate();

  const mutation = useMutation({
    mutationFn: (data: z.infer<typeof verifyEmailSchema>) => {
      return api.post<VerifyEmailResponse["body"]>(
        `/auth/verify-account?email=${encodeURIComponent(email)}`,
        data,
      );
    },
    onSuccess: async (res) => {
      if (res.success) {
        toast.success(res.message || "Email verified successfully");
        track("email_verified");
        await queryClient.invalidateQueries({ queryKey: ["session"] });
        const redirectTo = searchParams.get("redirectTo");
        const safeRedirect =
          redirectTo &&
          redirectTo.startsWith("/") &&
          !redirectTo.startsWith("//")
            ? redirectTo
            : "/dashboard";
        navigate(safeRedirect);
      }
    },
    onError: (err) => {
      if (import.meta.env.DEV) console.error("err", err);
      toast.error(err.message);
    },
  });

  const retryOtp = useMutation({
    mutationFn: (data: z.infer<typeof resendOtpSchema>) => {
      return api.post<ResendOtpResponse["body"]>(`/auth/resend-otp`, data);
    },
    onSuccess: (res) => {
      if (res.success) {
        toast.success(res.body.message || "OTP resent successfully");
      }
    },
    onError: (err) => {
      if (import.meta.env.DEV) console.error("err", err);
      toast.error(err.message);
    },
  });

  const onSubmit = (data: z.infer<typeof verifyEmailSchema>) => {
    mutation.mutate(data);
  };

  return (
    <div className="w-full text-center">
      <img
        alt=""
        aria-hidden="true"
        className="mx-auto h-28 w-auto"
        src="/verify.svg"
      />
      <h1 className="mt-4 text-heading font-semibold text-mainBlack">
        Enter your OTP
      </h1>
      <p className="mt-1 text-body text-ink-500">
        {email && (
          <span className="font-medium text-mainBlack">{email}</span>
        )}{" "}
        <span>Enter the code sent to your mail</span>
      </p>
      <div className="mt-6 text-start">
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="space-y-2 text-center"
        >
          <FormBox
            label="Verification Code"
            type="text"
            placeholder="Enter verification code"
            id="otp"
            register={register}
            errors={errors?.otp}
            name="otp"
            inputType="otp"
            control={control}
          />

          <Button
            className="h-11 rounded-full"
            onClick={(e) => {
              e.preventDefault();
              retryOtp.mutate({ email });
            }}
            type="button"
            variant="outline"
          >
            <Clock aria-hidden="true" />
            {retryOtp.isPending ? "Resending..." : "Resend code"}
          </Button>

          <div className="mt-6 space-y-2">
            <ActionBtn
              text="Verify and continue"
              type="submit"
              loading={mutation.isPending}
              className="h-11 w-full rounded-full bg-primary text-primary-foreground text-body hover:bg-primary/90"
            />
            <p className="text-caption text-ink-500">
              This email also gets your payment and low stock alerts
            </p>
            <p className="text-caption text-ink-500">
              Already have an account?{" "}
              <Link
                className="font-semibold text-mainGreen hover:underline"
                to="/auth/login"
              >
                Log in
              </Link>
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}
