import { createAuthMiddleware, isAPIError } from "better-auth/api";
import memberModel from "../models/member.model.js";
import { recordAudit } from "../services/audit.service.js";
import type { AuditAction, AuditActorRole } from "../types/audit.js";

/**
 * Auth events for the audit trail, captured from Better Auth's own hooks so
 * every entry point is covered: the app's controllers call `auth.api.*`, which
 * runs the same pipeline as an HTTP request to `/api/auth`.
 *
 * Two facts make this possible, verified against the installed 1.7.30:
 * - the `after` hook still runs when the endpoint threw; the failure arrives as
 *   `ctx.context.returned` (an `APIError`), not as an exception;
 * - a completed sign-in leaves the new session on `ctx.context.newSession`,
 *   which is how the second factor and the OAuth callback are recognised as the
 *   moment the user actually got in.
 *
 * Nothing here throws or blocks a login: a failed audit write must not lock a
 * trader out of their own account.
 */

type Entry = { action: AuditAction; summary: string };

/** Paths whose success is directly an auditable event. */
const SUCCESS_EVENTS: Record<string, Entry> = {
  "/sign-up/email": { action: "signup", summary: "Created the account" },
  "/sign-out": { action: "signout", summary: "Signed out" },
  "/request-password-reset": {
    action: "password_reset_requested",
    summary: "Asked for a password reset",
  },
  "/forget-password": {
    action: "password_reset_requested",
    summary: "Asked for a password reset",
  },
  "/email-otp/request-password-reset": {
    action: "password_reset_requested",
    summary: "Asked for a password reset",
  },
  "/reset-password": {
    action: "password_reset",
    summary: "Reset the password",
  },
  "/reset-password/:token": {
    action: "password_reset",
    summary: "Reset the password",
  },
  "/email-otp/reset-password": {
    action: "password_reset",
    summary: "Reset the password",
  },
  "/email-otp/verify-email": {
    action: "email_verified",
    summary: "Verified the email address",
  },
  "/verify-email": {
    action: "email_verified",
    summary: "Verified the email address",
  },
  "/two-factor/enable": {
    action: "two_factor_enabled",
    summary: "Turned on two-factor authentication",
  },
  "/two-factor/disable": {
    action: "two_factor_disabled",
    summary: "Turned off two-factor authentication",
  },
  "/revoke-session": {
    action: "session_revoked",
    summary: "Signed out a device",
  },
  "/revoke-other-sessions": {
    action: "session_revoked",
    summary: "Signed out all other devices",
  },
  "/revoke-sessions": {
    action: "session_revoked",
    summary: "Signed out every device",
  },
};

/**
 * Paths that complete a sign-in. A password sign-in with a second factor
 * returns `twoFactorRedirect` and no session, so the session is the signal -
 * only the request that actually created one is recorded as a sign-in.
 */
const SIGN_IN_PATHS = new Set([
  "/sign-in/email",
  "/sign-in/email-otp",
  "/sign-in/social",
  "/callback/:id",
  "/two-factor/verify-totp",
  "/two-factor/verify-otp",
  "/two-factor/verify-backup-code",
]);

/** Where a rejected attempt is worth recording (wrong password, wrong code). */
const FAILURE_PATHS = new Set([
  "/sign-in/email",
  "/sign-in/email-otp",
  "/two-factor/verify-totp",
  "/two-factor/verify-otp",
  "/two-factor/verify-backup-code",
]);

const TENANT_ROLES: readonly string[] = ["owner", "manager", "staff"];

/**
 * The user id for a sign-out has to be read *before* the endpoint deletes the
 * session. The two hooks share the same AuthContext object, so a WeakMap keyed
 * by it survives the gap without mutating a library-owned type.
 */
const pendingActor = new WeakMap<object, string>();

const resolveMembership = async (
  userId: string | null,
): Promise<{ tenantId: string | null; role: AuditActorRole }> => {
  if (!userId) return { tenantId: null, role: "anonymous" };

  const member = await memberModel
    .findOne({ userId, status: "active" })
    .select("organizationId role")
    .lean();

  if (!member) return { tenantId: null, role: "system" };

  const role = TENANT_ROLES.includes(member.role)
    ? (member.role as AuditActorRole)
    : "staff";

  return { tenantId: member.organizationId?.toString() ?? null, role };
};

const clientIp = (headers: Headers | undefined): string | undefined => {
  if (!headers) return undefined;

  // Render sits behind Cloudflare, which *overwrites* these headers with the
  // address it actually saw. x-forwarded-for is different: Render appends to
  // whatever the client sent, so its left side is forgeable and its right side
  // is the edge, not the trader.
  const edge =
    headers.get("cf-connecting-ip") ?? headers.get("true-client-ip");
  if (edge?.trim()) return edge.trim();

  // Fallback without the edge header: the rightmost hop, the same choice
  // Express makes with `trust proxy 1`. Best effort, and never claimed to be
  // more than that.
  const forwarded = headers.get("x-forwarded-for");
  if (!forwarded) return undefined;
  return forwarded
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean)
    .at(-1);
};

/**
 * Runs before the endpoint. Only sign-out needs it: the session is deleted by
 * the handler, so the actor has to be captured while it still exists.
 */
export const auditAuthBefore = createAuthMiddleware(async (ctx) => {
  if (ctx.path !== "/sign-out") return;

  try {
    const token = await ctx.getSignedCookie(
      ctx.context.authCookies.sessionToken.name,
      ctx.context.secret,
    );
    if (!token) return;

    const session = await ctx.context.internalAdapter.findSession(token);
    if (session?.user?.id) pendingActor.set(ctx.context, session.user.id);
  } catch {
    // Attribution is nice to have; a sign-out must never fail because of it.
  }
});

export const auditAuthAfter = createAuthMiddleware(async (ctx) => {
  const path = ctx.path;
  const returned = ctx.context.returned;
  const headers = ctx.headers;
  const userAgent = headers?.get("user-agent") ?? undefined;
  const ip = clientIp(headers);

  try {
    if (SIGN_IN_PATHS.has(path)) {
      const userId = ctx.context.newSession?.user?.id ?? null;

      if (userId) {
        const actor = await resolveMembership(userId);
        await recordAudit({
          tenantId: actor.tenantId,
          actorId: userId,
          actorRole: actor.role,
          action: "signin",
          targetType: "session",
          summary: "Signed in",
          metadata: { provider: path.startsWith("/callback") ? "social" : "password" },
          ip,
          userAgent,
        });
        return;
      }

      // A two-factor redirect is neither a success nor a failure.
      if (!isAPIError(returned) && FAILURE_PATHS.has(path)) return;

      if (isAPIError(returned) && FAILURE_PATHS.has(path)) {
        await recordAudit({
          actorRole: "anonymous",
          action: "signin_failed",
          targetType: "auth",
          summary: "Failed sign-in attempt",
          // Deliberately no email: an address someone mistyped, or someone
          // else's, is personal data we do not need to answer "was this
          // account attacked?".
          metadata: { path },
          ip,
          userAgent,
        });
      }
      return;
    }

    const event = SUCCESS_EVENTS[path];
    if (!event) return;
    if (isAPIError(returned)) return;

    const userId =
      pendingActor.get(ctx.context) ??
      ctx.context.newSession?.user?.id ??
      ctx.context.session?.user?.id ??
      null;
    const actor = await resolveMembership(userId);

    await recordAudit({
      tenantId: actor.tenantId,
      actorId: userId,
      actorRole: actor.role,
      action: event.action,
      targetType: "auth",
      summary: event.summary,
      ip,
      userAgent,
    });
  } catch (error) {
    // `recordAudit` already swallows its own failures; this catches everything
    // around it (context shape changes, a lookup blowing up) so an audit bug
    // can never turn into a failed login.
    void error;
  }
});
