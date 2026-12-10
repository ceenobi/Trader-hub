import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import type { Request } from "express";
import { MongoRateLimitStore } from "../libs/rate-limit-store.js";

const FIFTEEN_MINUTES = 15 * 60 * 1000;

const keyGenerator = (req: Request): string => {
  if (req.session?.userId) {
    return `session:${req.session.userId}`;
  }
  return `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;
};

const baseOptions = (max: number, windowMs: number, prefix: string) => ({
  windowMs,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator,
  // Shared across instances; see libs/rate-limit-store.ts.
  store: new MongoRateLimitStore(prefix),
});

export const globalLimiter = rateLimit({
  ...baseOptions(100, FIFTEEN_MINUTES, "rl:global:"),
  message: {
    success: false,
    message: "Too many requests, please try again later.",
  },
});

export const strictLimiter = rateLimit({
  ...baseOptions(10, FIFTEEN_MINUTES, "rl:strict:"),
  message: {
    success: false,
    message: "Too many attempts. Please try again later.",
  },
});

let customLimiterCount = 0;

export const customRateLimiter = (max: number, windowMinutes: number = 15) =>
  rateLimit({
    ...baseOptions(
      max,
      windowMinutes * 60 * 1000,
      `rl:custom:${++customLimiterCount}:`,
    ),
    message: {
      success: false,
      message: "Too many requests, please try again later.",
    },
  });
