import type { Request } from "express";

/**
 * The client's address, as best as it can be known behind a proxy.
 *
 * `x-forwarded-for` cannot be trusted on its left side: Render appends to
 * whatever the client sent, so the header arrives as
 * `<client-written>, <client>, <cloudflare>, <render>`. Only the entries the
 * edge added are real, and picking the client out of them would mean knowing
 * every provider's ranges. Cloudflare - which fronts Render - *overwrites*
 * `cf-connecting-ip` (and `true-client-ip`) with the address it saw, so those
 * are preferred. The rightmost forwarded entry is a best-effort fallback.
 *
 * This is not a security boundary by itself: it decides what we record and
 * how rate limits are bucketed, and the edge header is the only part a client
 * cannot forge.
 */
const fromGetter = (
  get: (name: string) => string | null | undefined,
): string | undefined => {
  const edge = get("cf-connecting-ip") ?? get("true-client-ip");
  if (edge?.trim()) return edge.trim();

  const forwarded = get("x-forwarded-for");
  if (!forwarded) return undefined;
  return forwarded
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean)
    .at(-1);
};

/** For callers that hold a Fetch-style `Headers` (the auth hooks). */
export const clientIpFromHeaders = (headers: Headers): string | undefined =>
  fromGetter((name) => headers.get(name));

/**
 * For Express requests. Falls back to `req.ip` (the socket address, or the
 * rightmost forwarded hop under `trust proxy`) when no header is present.
 */
export const clientIpFromRequest = (req: Request): string | undefined =>
  fromGetter((name) => {
    const value = req.headers[name];
    return Array.isArray(value) ? value[0] : value;
  }) ?? req.ip;
