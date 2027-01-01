import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  LogIn,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { FormBox } from "@/components/ui/formbox";
import { useBetaAgreement } from "@/features/legal/api";
import { BetaAgreementConsent } from "@/features/legal/beta-agreement-consent";
import { api } from "@/lib/api";
import {
  BETA_AGREEMENT_REQUIRED_MESSAGE,
  betaAgreementPayloadVersion,
  canSubmitWithBetaAgreement,
  isBetaAgreementAccepted,
} from "@/lib/beta-agreement";
import { queryClient } from "@/lib/utils";
import { signUpSchema } from "@/lib/validations";
import { getSessionQuery } from "@/middlewares/auth";
import type {
  AcceptTenantInviteResponse,
  TenantInviteDetailsResponse,
} from "@/types";

const accountSchema = signUpSchema.pick({
  name: true,
  phone: true,
  password: true,
});

type AccountFormData = z.infer<typeof accountSchema>;

const ROLE_LABELS = {
  manager: "Manager",
  staff: "Staff",
} as const;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-border/70 bg-card/80 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center px-4">
          <Link to="/" aria-label="Ownashop home">
            <img src="/logo-green.svg" alt="Ownashop" className="h-8 w-auto dark:brightness-0 dark:invert" />
          </Link>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}

function StateMessage({
  icon,
  title,
  message,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="text-center">
      <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-mainGreen/10">
        {icon}
      </div>
      <h1 className="mt-5 text-2xl font-bold text-mainBlack">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-softGray">{message}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export default function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [isVisible, setIsVisible] = useState(false);
  const [acceptedVersion, setAcceptedVersion] = useState<string | null>(null);
  const token = searchParams.get("token") ?? "";
  const betaQuery = useBetaAgreement();
  const betaStatus = betaQuery.data;
  const agreementAccepted = isBetaAgreementAccepted(
    betaStatus,
    acceptedVersion,
  );
  const canAccept = canSubmitWithBetaAgreement(
    betaStatus,
    agreementAccepted,
  );
  const currentPath = `/invite/accept?token=${encodeURIComponent(token)}`;
  const loginLink = `/auth/login?redirectTo=${encodeURIComponent(currentPath)}`;

  const inviteQuery = useQuery({
    queryKey: ["tenant-invite", token],
    queryFn: () =>
      api.get<TenantInviteDetailsResponse["body"]>(
        `/invites/${encodeURIComponent(token)}`,
      ),
    enabled: Boolean(token),
    retry: false,
  });

  const sessionQuery = useQuery({
    ...getSessionQuery(),
    retry: false,
  });
  const session = sessionQuery.data ?? null;

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AccountFormData>({
    resolver: zodResolver(accountSchema),
    mode: "onChange",
  });

  const acceptMutation = useMutation({
    mutationFn: (payload: {
      token: string;
      name?: string;
      phone?: string;
      password?: string;
    }) => {
      const betaAgreementVersion = betaAgreementPayloadVersion(betaStatus);
      return api.post<AcceptTenantInviteResponse["body"]>("/invites/accept", {
        ...payload,
        ...(betaAgreementVersion && { betaAgreementVersion }),
      });
    },
    onSuccess: (response) => {
      if (response.body.requiresLogin) {
        toast.success(response.message);
        navigate(loginLink, { replace: true });
        return;
      }

      toast.success(response.message);
      void queryClient.invalidateQueries({ queryKey: ["session"] });
      navigate("/dashboard", { replace: true });
    },
    onError: (error) => toast.error(error.message),
  });

  const acceptExisting = () => {
    if (!canSubmitWithBetaAgreement(betaStatus, agreementAccepted)) {
      toast.error(
        betaStatus
          ? BETA_AGREEMENT_REQUIRED_MESSAGE
          : "Check your connection and try again.",
      );
      return;
    }
    acceptMutation.mutate({ token });
  };

  if (!token) {
    return (
      <Shell>
        <StateMessage
          icon={<AlertCircle className="size-8 text-destructive" />}
          title="This link is incomplete"
          message="The invitation link is missing its token. Ask the person who invited you to send it again."
          action={
            <ButtonLink
              className="h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
              to="/"
            >
              Go to Ownashop
            </ButtonLink>
          }
        />
      </Shell>
    );
  }

  if (inviteQuery.isPending) {
    return (
      <Shell>
        <div className="flex flex-col items-center py-10 text-center">
          <Loader2
            className="size-8 animate-spin text-mainGreen motion-reduce:animate-none"
            aria-hidden="true"
          />
          <p className="mt-4 text-sm text-softGray">Checking your invitation…</p>
        </div>
      </Shell>
    );
  }

  if (inviteQuery.isError || !inviteQuery.data) {
    return (
      <Shell>
        <StateMessage
          icon={<AlertCircle className="size-8 text-destructive" />}
          title="Invitation unavailable"
          message={
            inviteQuery.error?.message ??
            "This invitation is invalid or has already been used."
          }
          action={
            <ButtonLink
              variant="outline"
              className="h-11 rounded-full"
              to="/auth/login"
            >
              <LogIn aria-hidden="true" />
              Go to login
            </ButtonLink>
          }
        />
      </Shell>
    );
  }

  const invite = inviteQuery.data.body;
  const sameAccount =
    Boolean(session?.email) &&
    session!.email.toLowerCase() === invite.email.toLowerCase();
  const signedInAsSomeoneElse = Boolean(session) && !sameAccount;

  return (
    <Shell>
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-full bg-mainGreen/10">
          <ShieldCheck aria-hidden="true" className="size-5 text-mainGreen" />
        </span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-mainGreen">
            Team invitation
          </p>
          <p className="text-sm text-softGray">
            {invite.inviterName} invited you to join
          </p>
        </div>
      </div>

      <h1 className="mt-5 text-3xl font-bold leading-tight text-mainBlack">
        {invite.tenantName}
      </h1>
      <p className="mt-2 text-sm leading-6 text-softGray">
        You’ve been invited as a{" "}
        <span className="font-semibold text-mainBlack">
          {ROLE_LABELS[invite.role]}
        </span>{" "}
        for <span className="font-semibold text-mainBlack">{invite.email}</span>.
      </p>
      {invite.storeNames?.length > 0 && (
        <p className="mt-2 flex items-start gap-2 text-sm leading-6 text-softGray">
          <MapPin aria-hidden="true" className="mt-1 size-4 shrink-0 text-mainGreen" />
          <span>
            Your locations:{" "}
            <span className="font-semibold text-mainBlack">
              {invite.storeNames.join(", ")}
            </span>
          </span>
        </p>
      )}

      <ul className="mt-5 space-y-2 rounded-2xl bg-muted/50 p-4 text-sm text-softGray">
        <li className="flex items-center gap-2">
          <CheckCircle2 aria-hidden="true" className="size-4 text-mainGreen" />
          Work with your team in one business account
        </li>
        <li className="flex items-center gap-2">
          <CheckCircle2 aria-hidden="true" className="size-4 text-mainGreen" />
          Your access is limited to your assigned locations
        </li>
      </ul>

      {invite.accountExists ? (
        <div className="mt-6">
          {sameAccount ? (
            <>
              <p className="text-sm leading-6 text-softGray">
                You’re signed in as{" "}
                <span className="font-semibold text-mainBlack">
                  {invite.email}
                </span>
                . Accept the invitation to join this business.
              </p>
              <BetaAgreementConsent
                className="mt-4"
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
              <Button
                className="mt-4 h-12 w-full rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90"
                disabled={!canAccept || acceptMutation.isPending}
                onClick={acceptExisting}
              >
                {acceptMutation.isPending ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <ArrowRight aria-hidden="true" />
                )}
                {acceptMutation.isPending
                  ? "Accepting…"
                  : "Accept invitation"}
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm leading-6 text-softGray">
                An Ownashop account already exists for {invite.email}.{" "}
                {signedInAsSomeoneElse
                  ? `You’re currently signed in as ${session!.email}. Log in with the invited email to accept.`
                  : "Log in with that email to accept the invitation."}
              </p>
              <ButtonLink
                className="mt-4 h-12 w-full rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90"
                to={loginLink}
              >
                <LogIn aria-hidden="true" />
                Log in to accept
              </ButtonLink>
            </>
          )}
        </div>
      ) : (
        <form
          className="mt-6 space-y-3"
          noValidate
          onSubmit={handleSubmit((values) => {
            if (!canSubmitWithBetaAgreement(betaStatus, agreementAccepted)) {
              toast.error(
                betaStatus
                  ? BETA_AGREEMENT_REQUIRED_MESSAGE
                  : "Check your connection and try again.",
              );
              return;
            }
            acceptMutation.mutate({ token, ...values });
          })}
        >
          <p className="text-sm leading-6 text-softGray">
            Create your account to join. This email is already verified by the
            invitation.
          </p>
          <FormBox
            label="Full name"
            type="text"
            placeholder="Your full name"
            id="invite-name"
            register={register}
            errors={errors.name}
            name="name"
          />
          <FormBox
            label="Phone number"
            type="tel"
            placeholder="+234000000000"
            id="invite-phone"
            register={register}
            errors={errors.phone}
            name="phone"
          />
          <FormBox
            label="Password"
            type="password"
            placeholder="At least 8 characters"
            id="invite-password"
            register={register}
            errors={errors.password}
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
          <Button
            type="submit"
            className="h-12 w-full rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90"
            disabled={!canAccept || acceptMutation.isPending}
          >
            {acceptMutation.isPending ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <ArrowRight aria-hidden="true" />
            )}
            {acceptMutation.isPending ? "Joining…" : "Create account and join"}
          </Button>
        </form>
      )}

      <p className="mt-6 text-center text-xs text-softGray">
        Not expecting this? You can safely ignore the invitation.
      </p>
    </Shell>
  );
}
