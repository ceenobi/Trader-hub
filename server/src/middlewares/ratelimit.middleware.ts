import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import type { Request } from "express";
import { env } from "../config/keys.js";
import { MongoRateLimitStore } from "../libs/rate-limit-store.js";
import { UpstashRateLimitStore } from "../libs/upstash-rate-limit-store.js";
import { clientIpFromRequest } from "../libs/client-ip.js";

const FIFTEEN_MINUTES = 15 * 60 * 1000;

/**
 * Development should not fight the limiter: the SPA makes many parallel reads,
 * SSE reconnects while the server restarts, and every local tab shares one IP.
 * Production keeps meaningful ceilings (the limiter runs before the session is
 * resolved, so its key is the client IP).
 */
const isProduction = env.NODE_ENV === "production";
const limit = (productionMax: number, developmentMax: number): number =>
  isProduction ? productionMax : developmentMax;

// Prefer Upstash Redis (one round trip, native TTL) when configured; keep the
// MongoDB store as the zero-infrastructure fallback.
const createRateLimitStore = (prefix: string) =>
  env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
    ? new UpstashRateLimitStore(prefix)
    : new MongoRateLimitStore(prefix);

const keyGenerator = (req: Request): string => {
  if (req.session?.userId) {
    return `session:${req.session.userId}`;
  }
  // Not req.ip: behind Render's proxy chain that is the proxy's address, so
  // every anonymous client would share one bucket. See libs/client-ip.ts.
  return `ip:${ipKeyGenerator(clientIpFromRequest(req) ?? "unknown")}`;
};

const baseOptions = (max: number, windowMs: number, prefix: string) => ({
  windowMs,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator,
  // Shared across instances; see libs/rate-limit-store.ts and
  // libs/upstash-rate-limit-store.ts.
  store: createRateLimitStore(prefix),
});

export const globalLimiter = rateLimit({
  ...baseOptions(
    limit(600, 10_000),
    FIFTEEN_MINUTES,
    "rl:global:",
  ),
  message: {
    success: false,
    message: "Too many requests, please try again later.",
  },
});

export const strictLimiter = rateLimit({
  ...baseOptions(limit(20, 1_000), FIFTEEN_MINUTES, "rl:strict:"),
  message: {
    success: false,
    message: "Too many attempts. Please try again later.",
  },
});

let customLimiterCount = 0;

export const customRateLimiter = (max: number, windowMinutes: number = 15) =>
  rateLimit({
    ...baseOptions(
      limit(max, max * 20),
      windowMinutes * 60 * 1000,
      `rl:custom:${++customLimiterCount}:`,
    ),
    message: {
      success: false,
      message: "Too many requests, please try again later.",
    },
  });
