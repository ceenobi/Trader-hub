import { signUpSchema } from "@/lib/validations";
import { track } from "@/lib/analytics";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FormBox } from "@/components/ui/formbox";
import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { GoogleIcon } from "@/components/ui/google-icon";
import { useAuthProviders } from "@/features/auth/api";
import { useBetaAgreement } from "@/features/legal/api";
import { BetaAgreementConsent } from "@/features/legal/beta-agreement-consent";
import { signInWithGoogle } from "@/lib/auth-client";
import {
  BETA_AGREEMENT_REQUIRED_MESSAGE,
  betaAgreementPayloadVersion,
  canSubmitWithBetaAgreement,
  isBetaAgreementAccepted,
} from "@/lib/beta-agreement";
import { useMutation } from "@tanstack/react-query";
import type { RegisterResponse } from "@/types";
import { api } from "@/lib/api";
import { clearOnboardingProgress } from "@/lib/onboarding-progress";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export default function Register() {
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [acceptedVersion, setAcceptedVersion] = useState<string | null>(null);
  const providersQuery = useAuthProviders();
  const betaQuery = useBetaAgreement();
  const betaStatus = betaQuery.data;
  const agreementAccepted = isBetaAgreementAccepted(
    betaStatus,
    acceptedVersion,
  );
  // Hide Google unless the agreement status is known and inactive, so a stale
  // provider cache can never show a bypass while the gate is active.
  const googleEnabled =
    (providersQuery.data?.body.google ?? false) &&
    betaStatus?.enabled === false;
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof signUpSchema>>({
    resolver: zodResolver(signUpSchema),
    mode: "onChange",
  });
  const navigate = useNavigate();

  const mutation = useMutation({
    mutationFn: (data: z.infer<typeof signUpSchema>) => {
      const betaAgreementVersion = betaAgreementPayloadVersion(betaStatus);
      return api.post<RegisterResponse["body"]>("/auth/register", {
        ...data,
        ...(betaAgreementVersion && { betaAgreementVersion }),
      });
    },
    onSuccess: (res, variables) => {
      if (res.success) {
        clearOnboardingProgress();
        track("registered");
        toast.success(res.message);
        navigate(
          `/verify-account?email=${encodeURIComponent(variables.email)}`,
        );
      }
    },
    onError: (err) => {
      if (import.meta.env.DEV) console.error("err", err);
      toast.error(err.message);
    },
  });

  const canSubmit =
    canSubmitWithBetaAgreement(betaStatus, agreementAccepted) &&
    !mutation.isPending;

  const onSubmit = (data: z.infer<typeof signUpSchema>) => {
    if (!canSubmitWithBetaAgreement(betaStatus, agreementAccepted)) {
      toast.error(
        betaStatus
          ? BETA_AGREEMENT_REQUIRED_MESSAGE
          : "Check your connection and try again.",
      );
      return;
    }
    mutation.mutate(data);
  };

  return (
    <div className="w-full max-w-100 mx-auto lg:ml-0 py-10">
      <h1 className="font-semibold text-heading md:text-display-lg">
        Create your account
      </h1>
      <p className="text-body font-semibold text-ink-500">
        Set up your shop in 3 minutes.
      </p>
      {googleEnabled && (
        <div className="mt-6">
          <Button
            className="h-11 w-full rounded-full border-border-soft text-body"
            onClick={() => void signInWithGoogle("/dashboard")}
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
          label="Fullname"
          type="text"
          placeholder="Your fullname"
          id="name"
          register={register}
          errors={errors?.name}
          name="name"
        />
        <FormBox
          label="Phone number"
          type="tel"
          placeholder="+234000000000"
          id="phone"
          register={register}
          errors={errors?.phone}
          name="phone"
        />
        <FormBox
          label="Email"
          type="email"
          placeholder="email@example.com"
          id="email"
          register={register}
          errors={errors?.email}
          name="email"
        />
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
        <BetaAgreementConsent
          status={betaStatus}
          isLoading={
            betaQuery.isPending ||
            (betaQuery.isFetching && !betaStatus && !betaQuery.isError)
          }
          isError={betaQuery.isError}
          isRetrying={betaQuery.isFetching}
          onRetry={() => void betaQuery.refetch()}
          accepted={agreementAccepted}
          onAcceptedChange={(accepted) =>
            setAcceptedVersion(
              accepted && betaStatus?.enabled ? betaStatus.version : null,
            )
          }
        />
        <ActionBtn
          text="Create account"
          type="submit"
          loading={mutation.isPending}
          disabled={!canSubmit}
          className="h-11 w-full rounded-full bg-primary text-primary-foreground text-body hover:bg-primary/90"
        />
      </form>
      <div className="flex items-center justify-center gap-4 mt-6 mb-2">
        <p className="text-caption text-ink-500">
          Already have an account?{" "}
          <Link
            to="/auth/login"
            className="font-semibold text-mainGreen hover:underline"
          >
            Login
          </Link>
        </p>
      </div>
      <div className="flex items-center justify-center gap-4">
        <p className="text-caption text-ink-500">
          We handle your data as described in the{" "}
          <Link
            className="font-semibold text-mainGreen hover:underline"
            to="/privacy"
          >
            Privacy Policy
          </Link>
          .{" "}
        </p>
      </div>
    </div>
  );
}
