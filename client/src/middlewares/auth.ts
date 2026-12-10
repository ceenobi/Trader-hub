import { queryOptions } from "@tanstack/react-query";
import type { MiddlewareFunction } from "react-router";
import { redirect } from "react-router";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type { GetSessionResponse } from "@/types";

export const getSessionQuery = () =>
  queryOptions({
    queryKey: ["session"],
    queryFn: async () => {
      const res = await api.get<GetSessionResponse["body"]>("/auth/me");
      return res.body || null;
    },
    staleTime: 60 * 1000,
  });

export const requireAuth: MiddlewareFunction = async ({ request }, next) => {
  const session = await queryClient.query(getSessionQuery());
  const { pathname } = new URL(request.url);
  if (!session) {
    const url = new URL(request.url);
    const params = new URLSearchParams();
    params.set("redirectTo", `${url.pathname}${url.search}`);
    throw redirect(`/auth/login?${params}`);
  }

  if (
    session.membershipStatus === "removed" &&
    pathname !== "/access-removed"
  ) {
    throw redirect("/access-removed");
  }

  if (
    pathname === "/access-removed" &&
    session.membershipStatus !== "removed"
  ) {
    return redirect("/dashboard");
  }

  if (!session.emailVerified) {
    const url = new URL(request.url);
    const params = new URLSearchParams({
      email: session.email,
      redirectTo: `${url.pathname}${url.search}`,
    });
    throw redirect(`/verify-account?${params}`);
  }

  if (!session.isOnboarded && !pathname.startsWith("/onboarding")) {
    return redirect("/onboarding");
  }

  // An onboarded user has no reason to re-enter the setup steps. The success
  // page is kept visible so the completion screen can still be shown.
  if (
    session.isOnboarded &&
    pathname.startsWith("/onboarding") &&
    pathname !== "/onboarding/success"
  ) {
    return redirect("/dashboard");
  }

  return await next();
};

export const sessionMiddleware: MiddlewareFunction = async (
  { request },
  next,
) => {
  try {
    const session = await queryClient.query(getSessionQuery());
    // // 1. Email Verification Check
    const { pathname } = new URL(request.url);
    if (session && !session?.emailVerified && pathname !== "/verify-account") {
      return redirect(
        `/verify-account?email=${encodeURIComponent(session.email)}`,
      );
    }
    if (session) {
      return session;
    }
  } catch {
    // not authenticated — silently continue
  }
  return await next();
};

export const guestMiddleware: MiddlewareFunction = async (
  { request },
  next,
) => {
  const { pathname } = new URL(request.url);
  try {
    const session = await queryClient.query(getSessionQuery());
    if (pathname === "/verify-account" && session && !session.emailVerified)
      return await next();
    if (session) {
      const url = new URL(request.url);
      // A redirect target means the visitor may be switching accounts (for
      // example, accepting a team invitation). Let them reach the form.
      if (url.searchParams.get("redirectTo")) return await next();
      if (session.membershipStatus === "removed") {
        return redirect("/access-removed");
      }
      if (!session.emailVerified) {
        return redirect(
          `/verify-account?email=${encodeURIComponent(session.email)}`,
        );
      }
      if (!session.isOnboarded) return redirect("/onboarding");
      return redirect("/dashboard");
    }
  } catch {
    // not authenticated — silently continue
  }
  return await next();
};
