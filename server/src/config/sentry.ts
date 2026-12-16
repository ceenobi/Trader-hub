import * as Sentry from "@sentry/node";
import { env } from "./keys.js";

/**
 * Server error tracking and tracing. Optional: without a DSN nothing is
 * initialized and `captureServerException` is a no-op. Initialized at import
 * time, before routes, so Express instrumentation can hook them.
 */
const enabled = Boolean(env.SENTRY_DSN);

/** Reads a 0-1 sample rate from the environment, falling back when invalid. */
const sampleRate = (raw: string | undefined, fallback: number): number => {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
};

// Traces are sampled: every request locally so tracing can be verified, and a
// tenth of requests in production. SENTRY_TRACES_SAMPLE_RATE overrides both.
const tracesSampleRate = sampleRate(
  env.SENTRY_TRACES_SAMPLE_RATE,
  env.NODE_ENV === "production" ? 0.1 : 1,
);

// Staging and production both run NODE_ENV=production, so the environment
// needs its own value to keep the two apart in Sentry. The release ties events
// to the deployed commit; Render injects RENDER_GIT_COMMIT.
const environment = env.SENTRY_ENVIRONMENT || env.NODE_ENV;
const release = env.SENTRY_RELEASE || env.RENDER_GIT_COMMIT || undefined;

if (enabled) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment,
    release,
    tracesSampleRate,
    // Traces carry the same request data an error would, so the rule that a
    // request must not leak cookies, auth headers, bodies or customer data to
    // Sentry applies here too. Errors are scrubbed again in beforeSend.
    dataCollection: {
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
    },
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.data;
      }
      return event;
    },
  });
}

export const isSentryEnabled = (): boolean => enabled;

export const captureServerException = (error: unknown): void => {
  if (enabled) Sentry.captureException(error);
};
