import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { track } from "@/lib/analytics";
import { clearOfflineDeviceData } from "@/lib/offline-db";
import {
  clearOnboardingProgress,
  readOnboardingProgress,
  writeOnboardingProgress,
  type OnboardingDraft,
  type OnboardingStep,
} from "@/lib/onboarding-progress";
import { queryClient } from "@/lib/utils";
import { createStoreSchema } from "@/lib/validations";
import { getSessionQuery } from "@/middlewares/auth";
import type { CreateStoreResponse, StoreListResponse } from "@/types";
import type z from "zod";
import Step1 from "./step1";
import Step2 from "./step2";
import Step3 from "./step3";
import Step4 from "./step4";

type StoreFormData = z.infer<typeof createStoreSchema>;
type Step1FormData = Pick<
  StoreFormData,
  "businessName" | "category" | "address"
>;
type Step2FormData = Pick<StoreFormData, "store">;

export type OnboardingOutletContext = {
  /** Clears saved progress and the in-memory snapshot that could re-save it. */
  resetOnboarding: () => void;
};

const isStep = (value: number): value is OnboardingStep =>
  value === 1 || value === 2 || value === 3 || value === 4;
const isStoreStep = (value: OnboardingStep): value is 3 | 4 =>
  value === 3 || value === 4;

export default function OnboardingLayout() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isOnboardSuccess = location.pathname === "/onboarding/success";
  // requireAuth already loaded the session, so the owner id is available
  // synchronously and another account's draft is never resumed.
  const sessionQuery = useQuery(getSessionQuery());
  const ownerId = sessionQuery.data?._id;
  const [saved, setSaved] = useState(() => readOnboardingProgress(ownerId));
  const finishing = useRef(false);

  const requestedStep = Number(searchParams.get("step") ?? "1");
  const step: OnboardingStep = isStep(requestedStep) ? requestedStep : 1;
  const reference =
    searchParams.get("reference") ?? searchParams.get("trxref") ?? null;

  const [storeDraft, setStoreDraft] = useState<OnboardingDraft>(
    () => saved?.draft ?? {},
  );
  const [storeId, setStoreId] = useState<string | null>(
    () => saved?.storeId ?? null,
  );
  const [checkoutReference, setCheckoutReference] = useState<string | null>(
    () => saved?.checkoutReference ?? null,
  );

  const setStep = useCallback(
    (nextStep: OnboardingStep) => {
      track("onboarding_step_completed", { step: nextStep - 1 });
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.set("step", String(nextStep));
        return next;
      });
    },
    [setSearchParams],
  );

  // Persist partial input as well: the layout effect writes the whole draft
  // on every change, so a reload resumes exactly what the user typed.
  const handleStep1DraftChange = useCallback((data: Partial<Step1FormData>) => {
    setStoreDraft((current) => ({ ...current, ...data }));
  }, []);

  const handleStep2DraftChange = useCallback((data: Partial<Step2FormData>) => {
    setStoreDraft((current) => ({
      ...current,
      store: { ...current.store, ...data.store },
    }));
  }, []);

  // Clears saved progress and the in-memory snapshot that could re-save it
  // when the user navigates back to /onboarding in the same tab.
  const resetOnboarding = useCallback(() => {
    finishing.current = true;
    clearOnboardingProgress();
    setSaved(null);
  }, []);

  // Keep the saved onboarding progress on purpose: signing out mid-onboarding
  // should let the user sign back in and continue from the same step.
  const logoutMutation = useMutation({
    mutationFn: () => api.post("/auth/logout", {}),
    onSuccess: async () => {
      await clearOfflineDeviceData();
      queryClient.clear();
      navigate("/auth/login", { replace: true });
    },
    onError: (error) => toast.error(error.message),
  });

  const createStoreMutation = useMutation({
    mutationFn: (data: StoreFormData) =>
      api.post<CreateStoreResponse["body"]>("/stores", data),
    onSuccess: (response) => {
      if (!response.success) {
        toast.error(response.message);
        return;
      }

      setStoreId(response.body._id);
      toast.success(response.message);
      setStep(3);
    },
    onError: (error) => toast.error(error.message),
  });

  const hasStep1Data = Boolean(
    storeDraft.businessName &&
      storeDraft.category?.length &&
      storeDraft.address,
  );

  // Step 3/4 can be re-entered after a failed payment or from the dashboard's
  // "Manage plan" link, when no store ID was saved locally.
  const needsStoredStore = isStoreStep(step) && !storeId;
  const storesQuery = useQuery({
    queryKey: ["tenant-stores"],
    queryFn: () => api.get<StoreListResponse["body"]>("/stores"),
    enabled: needsStoredStore,
  });
  const restoredStoreId = storesQuery.data?.body[0]?._id ?? null;
  const effectiveStoreId = storeId ?? restoredStoreId;

  // Derive the reachable step instead of changing state from an effect: a
  // saved step must not be trusted if its prerequisite data is missing.
  let effectiveStep: OnboardingStep = step;
  if (effectiveStep === 2 && !hasStep1Data) effectiveStep = 1;
  if (isStoreStep(effectiveStep) && !effectiveStoreId) {
    if (!storesQuery.isPending) effectiveStep = 1;
  }
  const isRestoringStore =
    isStoreStep(step) && !effectiveStoreId && storesQuery.isPending;

  // A plain /onboarding visit resumes where the user left off. While that
  // redirect is pending, don't overwrite the saved progress with step 1.
  const resumeStep =
    !isOnboardSuccess && !searchParams.has("step") ? saved?.step : undefined;

  useEffect(() => {
    // Without an owner id the record could be adopted by the wrong account
    // later, so wait until the session is known.
    if (!ownerId || isOnboardSuccess || finishing.current || resumeStep) return;
    writeOnboardingProgress({
      step: effectiveStep,
      draft: storeDraft,
      storeId: isStoreStep(effectiveStep)
        ? (effectiveStoreId ?? undefined)
        : undefined,
      checkoutReference: reference ?? checkoutReference ?? undefined,
      ownerId,
    });
  }, [
    checkoutReference,
    effectiveStep,
    effectiveStoreId,
    isOnboardSuccess,
    ownerId,
    reference,
    resumeStep,
    storeDraft,
  ]);

  if (resumeStep) {
    const suffix = reference
      ? `&reference=${encodeURIComponent(reference)}`
      : "";
    return <Navigate to={`/onboarding?step=${resumeStep}${suffix}`} replace />;
  }

  const handleStep1Submit = (data: Step1FormData) => {
    setStoreDraft((current) => ({ ...current, ...data }));
    setStep(2);
  };

  const handleStep2Back = (data: Step2FormData) => {
    setStoreDraft((current) => ({ ...current, ...data }));
    setStep(1);
  };

  const handleStep2Submit = (data: Step2FormData) => {
    const result = createStoreSchema.safeParse({ ...storeDraft, ...data });

    if (!result.success) {
      toast.error(
        result.error.issues[0]?.message ??
          "Complete the business details before continuing.",
      );
      setStep(1);
      return;
    }

    setStoreDraft(result.data);
    createStoreMutation.mutate(result.data);
  };

  const handleCheckoutStarted = (nextReference: string) => {
    setCheckoutReference(nextReference);
  };

  const finishOnboarding = (
    paymentReference?: string,
    mode: "payment" | "trial" = "payment",
  ) => {
    resetOnboarding();
    setStoreId(null);
    setStoreDraft({});
    setCheckoutReference(null);
    void queryClient.invalidateQueries({ queryKey: ["session"] });
    void queryClient.invalidateQueries({ queryKey: ["subscription-current"] });

    const successPath =
      mode === "trial"
        ? "/onboarding/success?trial=1"
        : paymentReference
          ? `/onboarding/success?reference=${encodeURIComponent(paymentReference)}`
          : "/onboarding/success";
    navigate(successPath, { replace: true });
  };

  const step1Defaults = {
    businessName: storeDraft.businessName,
    category: storeDraft.category,
    address: storeDraft.address,
  };
  const step2Defaults = storeDraft.store
    ? { store: storeDraft.store }
    : undefined;

  return (
    <div className="container mx-auto p-4 flex flex-col">
      <nav className="flex justify-between items-center">
        <Link to="/">
          <img src="/logo-green.svg" alt="ownashop logo" className="dark:brightness-0 dark:invert" />
        </Link>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={logoutMutation.isPending}
          onClick={() => logoutMutation.mutate()}
        >
          <LogOut aria-hidden="true" />
          {logoutMutation.isPending ? "Signing out…" : "Logout"}
        </Button>
        {!isOnboardSuccess && (
          <Link to="/">
            <Button variant="secondary">Finish later</Button>
          </Link>
        )}
      </nav>
      <section className="max-w-600 mx-auto">
        {isOnboardSuccess ? (
          <Outlet
            context={{ resetOnboarding } satisfies OnboardingOutletContext}
          />
        ) : (
          <>
            <div className="mt-10 space-y-2">
              <div className="flex justify-center gap-4">
                {Array.from({ length: 4 }, (_, index) => (
                  <div
                    key={index}
                    className={`h-2 w-full rounded-sm transition-colors ${
                      index + 1 <= effectiveStep
                        ? "bg-primary text-primary-foreground"
                        : "bg-border-soft"
                    }`}
                  />
                ))}
              </div>
              <p className="text-micro text-softGray text-center">
                Step {effectiveStep} of 4
              </p>
            </div>
            <div className="py-10">
              {isRestoringStore && (
                <p className="text-center text-body text-softGray" role="status">
                  Restoring your progress…
                </p>
              )}
              {effectiveStep === 1 && (
                <Step1
                  defaultValues={step1Defaults}
                  onDraftChange={handleStep1DraftChange}
                  onSubmit={handleStep1Submit}
                />
              )}
              {effectiveStep === 2 && (
                <Step2
                  defaultValues={step2Defaults}
                  onDraftChange={handleStep2DraftChange}
                  onBack={handleStep2Back}
                  onSubmit={handleStep2Submit}
                  isCreatingStore={createStoreMutation.isPending}
                />
              )}
              {effectiveStep === 3 && effectiveStoreId && (
                <Step3
                  onContinue={() => setStep(4)}
                />
              )}
              {effectiveStep === 4 && effectiveStoreId && (
                <Step4
                  onBack={() => setStep(3)}
                  onFinish={finishOnboarding}
                  checkoutReference={reference ?? checkoutReference}
                  onCheckoutStarted={handleCheckoutStarted}
                />
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
