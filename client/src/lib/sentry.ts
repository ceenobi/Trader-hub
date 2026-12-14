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
        // URLs can carry tokens and emails in their query string.
        if (event.request.url) {
          try {
            const url = new URL(event.request.url);
            event.request.url = `${url.origin}${url.pathname}`;
          } catch {
            // Leave a non-URL value alone; Sentry scrubs what it recognizes.
          }
        }
      }
      return event;
    },
  });
};

export const captureClientError = (error: unknown): void => {
  if (sentryEnabled) Sentry.captureException(error);
};
