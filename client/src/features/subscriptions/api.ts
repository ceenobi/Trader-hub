import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  BillingPlanId,
  CancelSubscriptionResponse,
  CurrentSubscriptionResponse,
  ResumeSubscriptionResponse,
  SubscriptionCardLinkResponse,
  SubscriptionCheckoutResponse,
  SubscriptionPaymentsResponse,
  SubscriptionPlansResponse,
} from "@/types";

export const getCurrentSubscriptionQuery = () =>
  queryOptions({
    queryKey: ["subscription-current"],
    queryFn: () =>
      api.get<CurrentSubscriptionResponse["body"]>("/subscriptions/current"),
  });

export const useCurrentSubscription = () =>
  useQuery(getCurrentSubscriptionQuery());

export const getSubscriptionPaymentsQuery = () =>
  queryOptions({
    queryKey: ["subscription-payments"],
    queryFn: () =>
      api.get<SubscriptionPaymentsResponse["body"]>("/subscriptions/payments"),
  });

export const useSubscriptionPayments = () =>
  useQuery(getSubscriptionPaymentsQuery());

const invalidateBilling = () => {
  void queryClient.invalidateQueries({ queryKey: ["subscription-current"] });
  void queryClient.invalidateQueries({
    queryKey: ["subscription-payments"],
  });
  void queryClient.invalidateQueries({ queryKey: ["session"] });
  void queryClient.invalidateQueries({ queryKey: ["notifications"] });
};

export const cancelSubscription = () =>
  api.post<CancelSubscriptionResponse["body"]>("/subscriptions/cancel", {});

export const useCancelSubscription = () =>
  useMutation({
    mutationFn: cancelSubscription,
    onSuccess: () => {
      invalidateBilling();
    },
  });

export const resumeSubscription = () =>
  api.post<ResumeSubscriptionResponse["body"]>("/subscriptions/resume", {});

export const useResumeSubscription = () =>
  useMutation({
    mutationFn: resumeSubscription,
    onSuccess: () => {
      invalidateBilling();
    },
  });

export const createSubscriptionCardLink = () =>
  api.post<SubscriptionCardLinkResponse["body"]>(
    "/subscriptions/card-link",
    {},
  );

export const useCreateSubscriptionCardLink = () =>
  useMutation({ mutationFn: createSubscriptionCardLink });

export const getSubscriptionPlansQuery = () =>
  queryOptions({
    queryKey: ["subscription-plans"],
    queryFn: () =>
      api.get<SubscriptionPlansResponse["body"]>("/subscriptions/plans"),
  });

export const useSubscriptionPlans = () => useQuery(getSubscriptionPlansQuery());

export const startSubscriptionCheckout = (input: {
  planId: BillingPlanId;
  returnTo?: string;
}) =>
  api.post<SubscriptionCheckoutResponse["body"]>(
    "/subscriptions/checkout",
    input,
  );

export const useStartSubscriptionCheckout = () =>
  useMutation({ mutationFn: startSubscriptionCheckout });
