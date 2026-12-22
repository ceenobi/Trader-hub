import type { Request } from "express";

/**
 * The client's address, as best as it can be known behind a proxy.
 *
 * `x-forwarded-for` cannot be trusted on its left side: a proxy appends to
 * whatever the client sent, so the header arrives as
 * `<client-written>, <client>, ...`. Only the rightmost entry was written by
 * the nearest proxy, so that is the one used (the same hop Express takes with
 * `trust proxy 1`).
 *
 * Vendor edge headers (`cf-connecting-ip`, `true-client-ip`) are deliberately
 * NOT read: unless the deployment actually sits behind that edge, a client can
 * send any value and rotate it to dodge per-IP rate limits or forge audit IPs.
 * If the app is ever put behind Cloudflare, trusting them becomes a deployment
 * decision (a config switch), not a default.
 *
 * This is not a security boundary by itself: it decides what we record and how
 * rate limits are bucketed.
 */
const rightmostForwarded = (
  get: (name: string) => string | null | undefined,
): string | undefined => {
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
  rightmostForwarded((name) => headers.get(name));

/**
 * For Express requests. `req.ip` already resolves the rightmost forwarded hop
 * under the app's `trust proxy 1`; the header read is a fallback for a request
 * object without that setting.
 */
export const clientIpFromRequest = (req: Request): string | undefined =>
  req.ip ??
  rightmostForwarded((name) => {
    const value = req.headers[name];
    return Array.isArray(value) ? value[0] : value;
  });
