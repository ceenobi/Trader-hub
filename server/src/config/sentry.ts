import * as Sentry from "@sentry/node";
import { env } from "./keys.js";

/**
 * Server error tracking. Optional: without a DSN nothing is initialized and
 * `captureServerException` is a no-op. Initialized at import time, before
 * routes, so Express instrumentation can hook them.
 */
const enabled = Boolean(env.SENTRY_DSN);

if (enabled) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    // Traces are a cost/benefit choice; errors are the priority for now.
    tracesSampleRate: 0,
    // A crashed request must not leak cookies or auth headers upstream.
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
