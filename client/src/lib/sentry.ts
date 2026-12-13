import * as Sentry from "@sentry/react";

const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;

export const sentryEnabled = Boolean(dsn);

/** Opt-in error tracking: no DSN, no SDK, no network. */
export const initSentry = (): void => {
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    tracesSampleRate: 0,
    // Errors only; replay/capture would need explicit masking first.
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
      }
      return event;
    },
  });
};

export const captureClientError = (error: unknown): void => {
  if (sentryEnabled) Sentry.captureException(error);
};
