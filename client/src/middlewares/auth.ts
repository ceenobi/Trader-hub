import { queryOptions } from "@tanstack/react-query";
import type { MiddlewareFunction } from "react-router";
import { redirect } from "react-router";
import { adminGateRedirect, staffEntryPath } from "@/lib/admin";
import { ApiError, api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type { GetSessionResponse } from "@/types";

export const getSessionQuery = () =>
  queryOptions({
    queryKey: ["session"],
    queryFn: async () => {
      try {
        const res = await api.get<GetSessionResponse["body"]>("/auth/me");
        return res.body || null;
      } catch (error) {
        // A 401/403 means there is no usable session (expired cookie or a
        // blocked account). Treat it as signed out so guards redirect to the
        // right login instead of crashing the route.
        if (
          error instanceof ApiError &&
          (error.status === 401 || error.status === 403)
        ) {
          return null;
        }
        throw error;
      }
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

  // Staff accounts never enter the trader app, onboarding, or dashboard.
  const staffPath = staffEntryPath(session);
  if (staffPath) throw redirect(staffPath);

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

  // The plan-ended state is reachable during onboarding too, so an
  // un-onboarded user can see why their writes are blocked.
  if (
    !session.isOnboarded &&
    !pathname.startsWith("/onboarding") &&
    pathname !== "/subscription-inactive"
  ) {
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

const decideAdminRedirect = async (
  request: Request,
  mode: "shell" | "login" | "setup",
): Promise<void> => {
  const session = await queryClient.query(getSessionQuery());
  const url = new URL(request.url);
  const target = adminGateRedirect({
    mode,
    session,
    pathname: url.pathname,
    search: url.search,
  });
  if (target) throw redirect(target);
};

/** Guard for the admin shell: login → 2FA enrollment → portal. */
export const requireAdmin: MiddlewareFunction = async ({ request }, next) => {
  await decideAdminRedirect(request, "shell");
  return await next();
};

/** `/admin/login` is reachable by anonymous visitors and non-staff accounts. */
export const adminGuestMiddleware: MiddlewareFunction = async (
  { request },
  next,
) => {
  await decideAdminRedirect(request, "login");
  return await next();
};

/** Staff without 2FA must finish enrollment before the shell mounts. */
export const requireAdminSetup: MiddlewareFunction = async (
  { request },
  next,
) => {
  await decideAdminRedirect(request, "setup");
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
      const staffPath = staffEntryPath(session);
      if (staffPath) return redirect(staffPath);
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
