import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { LogIn, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { api } from "@/lib/api";
import { clearOfflineDeviceData } from "@/lib/offline-db";
import { clearOnboardingProgress } from "@/lib/onboarding-progress";
import { queryClient } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";

export default function AccessRemovedPage() {
  const navigate = useNavigate();
  const sessionQuery = useQuery(getSessionQuery());

  const logoutMutation = useMutation({
    mutationFn: () => api.post("/auth/logout", {}),
    onSuccess: async () => {
      await clearOfflineDeviceData();
      clearOnboardingProgress();
      void queryClient.invalidateQueries({ queryKey: ["session"] });
      queryClient.clear();
      navigate("/auth/login", { replace: true });
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-border/70 bg-card/80">
        <div className="container mx-auto flex h-16 items-center px-4">
          <Link to="/" aria-label="Ownashop home">
            <img src="/logo-green.svg" alt="Ownashop" className="h-8 w-auto dark:brightness-0 dark:invert" />
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm sm:p-8">
          <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-destructive/10">
            <ShieldAlert
              aria-hidden="true"
              className="size-8 text-destructive"
            />
          </div>
          <h1 className="mt-5 text-2xl font-bold text-mainBlack">
            Your team access was removed
          </h1>
          <p className="mt-2 text-sm leading-6 text-softGray">
            {sessionQuery.data?.tenantName
              ? `You no longer have access to ${sessionQuery.data.tenantName}.`
              : "You no longer have access to this business."}{" "}
            Ask an owner to send you a new invitation if you should still be on
            the team.
          </p>

          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button
              className="h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
            >
              <LogIn aria-hidden="true" />
              {logoutMutation.isPending ? "Signing out…" : "Sign out"}
            </Button>
            <ButtonLink variant="outline" className="h-11 rounded-full" to="/">
              Back to home
            </ButtonLink>
          </div>
        </div>
      </main>
    </div>
  );
}
