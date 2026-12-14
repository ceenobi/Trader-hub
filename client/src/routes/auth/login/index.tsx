import { loginSchema } from "@/lib/validations";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FormBox } from "@/components/ui/formbox";
import { Input } from "@/components/ui/input";
import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { GoogleIcon } from "@/components/ui/google-icon";
import { useAuthProviders } from "@/features/auth/api";
import { signInWithGoogle } from "@/lib/auth-client";
import { useMutation } from "@tanstack/react-query";
import type { AuthResponse } from "@/types";
import { api } from "@/lib/api";
import { cn, queryClient } from "@/lib/utils";
import { toast } from "sonner";

export default function Login() {
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [code, setCode] = useState("");
  const [twoFactorMethod, setTwoFactorMethod] = useState<"totp" | "otp">("totp");
  const [sendingCode, setSendingCode] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    mode: "onChange",
  });

  const providersQuery = useAuthProviders();
  const googleEnabled = providersQuery.data?.body.google ?? false;

  const redirectTo = searchParams.get("redirectTo");
  const safeRedirect =
    redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
      ? redirectTo
      : null;

  const mutation = useMutation({
    mutationFn: (data: z.infer<typeof loginSchema>) => {
      return api.post<AuthResponse["body"]>("/auth/login", data);
    },
    onSuccess: (res) => {
      if (res.success) {
        if (res.body.twoFactorRequired) {
          setTwoFactorRequired(true);
          toast.info("Enter the code from your authenticator app.");
          return;
        }
        toast.success(res?.message ?? "Logged in successfully");
        void queryClient.invalidateQueries({ queryKey: ["session"] });

        if (res.body.user?.membershipStatus === "removed") {
          navigate("/access-removed", { replace: true });
          return;
        }

        navigate(
          safeRedirect ??
            (res.body.user?.isOnboarded ? "/dashboard" : "/onboarding"),
          { replace: true },
        );
      }
    },
    onError: (err) => {
      if (import.meta.env.DEV) console.error("err", err);
      toast.error(err.message);
    },
  });

  const onSubmit = async (data: z.infer<typeof loginSchema>) => {
    mutation.mutate(data);
  };

  const verifyTwoFactor = async () => {
    if (!/^\d{6}$/.test(code)) {
      toast.error("Enter the 6-digit code.");
      return;
    }
    setVerifying(true);
    try {
      await api.post("/auth/2fa/verify-login", { code, method: twoFactorMethod });
      toast.success("Signed in.");
      await queryClient.invalidateQueries({ queryKey: ["session"] });
      navigate(safeRedirect ?? "/dashboard", { replace: true });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "That code is wrong.",
      );
    } finally {
      setVerifying(false);
    }
  };

  const sendEmailCode = async () => {
    setSendingCode(true);
    try {
      const response = await api.post<{ message: string }>(
        "/auth/2fa/send-otp",
        {},
      );
      setTwoFactorMethod("otp");
      toast.success(response.message);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not send a code.",
      );
    } finally {
      setSendingCode(false);
    }
  };

  if (twoFactorRequired) {
    return (
      <div className="w-full max-w-100 mx-auto lg:ml-0 py-10">
        <h1 className="font-bold text-2xl md:text-[40px]">Two-factor check</h1>
        <p className="text-sm font-semibold text-softGray">
          Enter the 6-digit code from your authenticator app.
        </p>
        <form
          className="mt-6 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void verifyTwoFactor();
          }}
        >
          <div>
            <label
              className="mb-1.5 block text-sm font-medium"
              htmlFor="two-factor-code"
            >
              Authentication code
            </label>
            <Input
              autoComplete="one-time-code"
              className="h-14 rounded-xl border-border-soft bg-card px-4 text-center text-title tracking-[0.3em] text-mainBlack tabular-nums md:text-title dark:bg-white/5"
              id="two-factor-code"
              inputMode="numeric"
              maxLength={6}
              onChange={(event) =>
                setCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="123456"
              value={code}
            />
          </div>
          <ActionBtn
            text="Verify and sign in"
            type="submit"
            loading={verifying}
            className="h-11 w-full rounded-full bg-mainGreen text-white text-body hover:bg-mainGreen/90"
          />
          <button
            className="w-full text-center text-xs font-medium text-mainGreen underline"
            disabled={sendingCode}
            onClick={() => void sendEmailCode()}
            type="button"
          >
            {sendingCode
              ? "Sending…"
              : twoFactorMethod === "otp"
                ? "Resend the code to my email"
                : "Email me a code instead"}
          </button>
          <button
            className="w-full text-center text-xs font-medium text-softGray underline"
            onClick={() => setTwoFactorRequired(false)}
            type="button"
          >
            Back to login
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="w-full max-w-100 mx-auto lg:ml-0 py-10">
      <h1 className="font-semibold text-heading md:text-display-lg">
        Welcome back
      </h1>
      <p className="text-body font-semibold text-softGray">
        Log in to see today’s sales and payments.
      </p>
      {googleEnabled && (
        <div className="mt-6">
          <Button
            className="h-11 w-full rounded-full border-border-soft text-body"
            onClick={() => void signInWithGoogle(safeRedirect ?? "/dashboard")}
            type="button"
            variant="outline"
          >
            <GoogleIcon className="size-4" />
            Continue with Google
          </Button>
          <div className="mt-4 flex items-center gap-3 text-caption text-ink-500">
            <span className="h-px flex-1 bg-border-soft" />
            or use your email
            <span className="h-px flex-1 bg-border-soft" />
          </div>
        </div>
      )}
      <form
        onSubmit={handleSubmit(onSubmit)}
        className={cn("space-y-2", googleEnabled ? "mt-4" : "mt-6")}
      >
        <FormBox
          label="Email or phone number"
          type="text"
          placeholder="you@example.com or +12345678901"
          id="identifier"
          register={register}
          errors={errors?.identifier}
          name="identifier"
        />
        <div className="relative">
          <FormBox
            label="Password"
            type="password"
            placeholder="At least 8 characters"
            id="password"
            register={register}
            errors={errors?.password}
            name="password"
            isVisible={isVisible}
            setIsVisible={setIsVisible}
          />
          <Link
            to="/forgot-password"
            className="absolute right-0 top-0 text-caption font-semibold text-mainGreen"
          >
            Forgot password?
          </Link>
        </div>
        <ActionBtn
          text="Log in"
          type="submit"
          loading={mutation.isPending}
          className="h-11 w-full rounded-full bg-mainGreen text-white text-body hover:bg-mainGreen/90"
        />
      </form>
      <div className="flex items-center justify-center gap-4 mt-6 mb-2">
        <p className="text-caption text-ink-500">
          New to Ojahub?{" "}
          <Link
            to="/auth/register"
            className="font-semibold text-mainGreen hover:underline"
          >
            Create account
          </Link>
        </p>
      </div>
    </div>
  );
}
