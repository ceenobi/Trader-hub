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
    <div className="flex flex-col w-full max-w-400 mx-auto p-4 text-center">
      <img src="/verify.svg" alt="verify-account" className="w-fit mx-auto" />
      <h1 className="text-[34px] font-bold text-mainBlack">Enter your OTP</h1>
      <p className="text-sm text-mainBlack font-semibold">
        {email}{" "}
        <span className="text-mainGreen">Enter the code sent to your mail</span>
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
            variant="secondary"
            className="bg-[#E3E7E5] text-xs text-center"
            onClick={(e) => {
              e.preventDefault();
              retryOtp.mutate({ email });
            }}
          >
            <Clock />
            {retryOtp.isPending ? "Resending..." : "Resend code"}
          </Button>

          <div className="mt-6 space-y-2">
            <ActionBtn
              text="Verify and continue"
              type="submit"
              loading={mutation.isPending}
              className="rounded-full w-full h-12 text-base bg-mainGreen hover:bg-mainGreen/90"
            />
            <p className="text-xs text-center font-medium text-softGray">
              This email also gets your payment and low stock alerts
            </p>
            <p className="text-xs text-center text-softGray">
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
