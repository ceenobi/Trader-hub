import { createAuthClient } from "better-auth/react";

const apiUrl = import.meta.env.VITE_API_URL as string | undefined;

/**
 * Better Auth's handler is mounted at `/api/auth` on the API server.
 * - Dev: the Vite proxy forwards `/api/auth` to the API.
 * - Production: the deployment must expose `/api/auth` (same origin or a
 *   proxy). When `VITE_API_URL` is absolute, its origin is used directly.
 */
const baseURL = apiUrl?.startsWith("http")
  ? new URL(apiUrl).origin
  : window.location.origin;

export const authClient = createAuthClient({
  baseURL,
  basePath: "/api/auth",
});

/** Starts the Google OAuth redirect. The router handles the return URL. */
export const signInWithGoogle = (callbackURL: string) =>
  authClient.signIn.social({
    provider: "google",
    callbackURL,
    errorCallbackURL: "/auth/login",
  });
