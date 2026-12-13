import crypto from "node:crypto";
import { env } from "../config/keys.js";
import { hashToken } from "./utils.js";

/**
 * Deterministic, unguessable invoice link token. It can be recomputed for
 * reminders without storing the plaintext; only its hash is persisted. Bumping
 * the invoice's tokenVersion rotates (invalidates) old links.
 */
export const createInvoiceToken = (
  invoiceId: string,
  version = 0,
): string =>
  crypto
    .createHmac("sha256", env.INVOICE_TOKEN_SECRET)
    .update(`invoice:${invoiceId}:${version}`)
    .digest("base64url");

export const invoiceTokenHash = (token: string): string => hashToken(token);

export const publicApiUrl = (): string =>
  env.PUBLIC_API_URL || `http://localhost:${env.PORT || 3800}`;

export const invoicePayUrl = (token: string): string =>
  `${publicApiUrl().replace(/\/$/, "")}/pay/${token}`;
