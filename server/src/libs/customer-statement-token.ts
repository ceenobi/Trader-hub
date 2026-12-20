import crypto from "node:crypto";
import { env } from "../config/keys.js";
import { publicApiUrl } from "./invoice-token.js";

/**
 * Deterministic capability token for a customer's shareable statement. Unlike
 * an invoice link the customer id is in the path and the token is verified by
 * recomputing it, so no hash is stored and no backfill is needed; bumping the
 * customer's statementTokenVersion revokes every older link.
 */
export const createStatementToken = (
  customerId: string,
  version = 0,
): string =>
  crypto
    .createHmac("sha256", env.INVOICE_TOKEN_SECRET)
    .update(`statement:${customerId}:${version}`)
    .digest("base64url");

export const statementTokenMatches = (
  customerId: string,
  version: number,
  token: string,
): boolean => {
  if (!token) return false;
  const expected = Buffer.from(createStatementToken(customerId, version));
  const actual = Buffer.from(token);
  return (
    expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual)
  );
};

export const customerStatementUrl = (
  customerId: string,
  version = 0,
): string =>
  `${publicApiUrl().replace(/\/$/, "")}/statement/${encodeURIComponent(customerId)}/${createStatementToken(customerId, version)}`;
