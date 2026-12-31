import crypto from "node:crypto";
import axios from "axios";
import { env } from "../config/keys.js";
import {
  isValidPremblySecretKey,
  mapPremblyOutcome,
  readPremblyReferenceId,
  readPremblyResponseCode,
  type PremblyOutcome,
} from "../libs/prembly.js";
import type { VerificationIdType } from "../libs/kyc.js";

export type PremblyTransportResponse = {
  status: number;
  data: unknown;
  headers?: Record<string, unknown>;
};

export type PremblyTransport = (input: {
  url: string;
  body: Record<string, string>;
  headers: Record<string, string>;
  timeoutMs: number;
}) => Promise<PremblyTransportResponse>;

export type PremblyVerifyInput = {
  idType: VerificationIdType;
  idNumber: string;
  submittedName: string;
  submittedDateOfBirth: string;
};

export type PremblyProvider = {
  isConfigured: () => boolean;
  verify: (input: PremblyVerifyInput) => Promise<PremblyOutcome>;
};

const BASE_URL = "https://api.prembly.com";
const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 60_000;
const MAX_WAIT_MS = 10_000;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const readNumberLike = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
};

const retryableHttpStatus = (status: number | undefined): boolean =>
  status === undefined ||
  status === 0 ||
  status === 429 ||
  status === 500 ||
  status === 502 ||
  status === 503;

const delayForAttempt = (
  envelope: Record<string, unknown> | null,
  attempt: number,
): number => {
  const errors = asRecord(envelope?.errors);
  const waitSeconds =
    readNumberLike(errors?.wait_seconds) ??
    readNumberLike(envelope?.wait_seconds);
  if (waitSeconds !== undefined && waitSeconds > 0) {
    return Math.min(waitSeconds * 1000, MAX_WAIT_MS);
  }
  // Exponential backoff, capped. First retry ~300ms, second ~600ms.
  return Math.min(300 * 2 ** (attempt - 1), MAX_WAIT_MS);
};

const axiosTransport: PremblyTransport = async ({
  url,
  body,
  headers,
  timeoutMs,
}) => {
  const response = await axios.post(url, body, {
    headers,
    timeout: timeoutMs,
    validateStatus: () => true,
  });
  return {
    status: response.status,
    data: response.data,
    headers: response.headers as Record<string, unknown>,
  };
};

const endpoints: Record<VerificationIdType, { path: string; field: string }> = {
  BVN: { path: "/api/v1/verification/api/bvn_basic/", field: "number" },
  NIN: { path: "/api/v1/verification/api/nin/", field: "number_nin" },
};

/**
 * Prembly adapter. It maps the provider envelope to our decision and handles
 * the bounded retry loop. Raw BVN/NIN values only ever live in this request
 * body; they are never logged or returned.
 */
export const createPremblyProvider = ({
  getSecretKey,
  transport = axiosTransport,
  sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  maxAttempts = MAX_ATTEMPTS,
  timeoutMs = REQUEST_TIMEOUT_MS,
}: {
  getSecretKey: () => string | undefined;
  transport?: PremblyTransport;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  timeoutMs?: number;
}): PremblyProvider => {
  const verify = async (input: PremblyVerifyInput): Promise<PremblyOutcome> => {
    const secretKey = getSecretKey();
    if (!secretKey || !isValidPremblySecretKey(secretKey)) {
      return { kind: "provider_error", code: "not_configured", referenceId: null };
    }

    const endpoint = endpoints[input.idType];
    const url = `${BASE_URL}${endpoint.path}`;
    const body = { [endpoint.field]: input.idNumber };

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      let response: PremblyTransportResponse | null = null;
      let networkFailure = false;

      try {
        response = await transport({
          url,
          body,
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-API-Key": secretKey,
            // A fresh key per HTTP attempt; 24h idempotency window at Prembly.
            "Idempotency-Key": crypto.randomUUID(),
          },
          timeoutMs,
        });
      } catch {
        networkFailure = true;
      }

      if (networkFailure || !response) {
        if (attempt < maxAttempts) {
          await sleep(
            delayForAttempt(null, attempt),
          );
          continue;
        }
        return {
          kind: "transient",
          code: "network",
          referenceId: null,
        };
      }

      const envelope = asRecord(response.data);
      const code = readPremblyResponseCode(envelope);

      // A valid provider response code wins over the HTTP status (for example
      // 402 with response_code 04 is an account-balance problem, not a retry).
      if (code) {
        const outcome = mapPremblyOutcome({
          envelope,
          submittedName: input.submittedName,
          submittedDateOfBirth: input.submittedDateOfBirth,
        });
        if (outcome.kind === "transient" && attempt < maxAttempts) {
          await sleep(delayForAttempt(envelope, attempt));
          continue;
        }
        return outcome;
      }

      if (retryableHttpStatus(response.status)) {
        if (attempt < maxAttempts) {
          await sleep(delayForAttempt(envelope, attempt));
          continue;
        }
        return {
          kind: "transient",
          code: `http_${response.status}`,
          referenceId: readPremblyReferenceId(envelope),
        };
      }

      return {
        kind: "provider_error",
        code: `http_${response.status}`,
        referenceId: readPremblyReferenceId(envelope),
      };
    }

    return { kind: "transient", code: "exhausted", referenceId: null };
  };

  return {
    isConfigured: () => {
      const secretKey = getSecretKey();
      return Boolean(secretKey && isValidPremblySecretKey(secretKey));
    },
    verify,
  };
};

export const premblyProvider = createPremblyProvider({
  getSecretKey: () => env.PREMBLY_SECRET_KEY || undefined,
});
