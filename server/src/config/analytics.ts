import { PostHog } from "posthog-node";
import { env } from "./keys.js";

/**
 * Server-side analytics, for events ad-blockers would otherwise drop (money
 * in, money out). It is optional: with no key every call is a no-op, so
 * development and tests never send anything.
 */
const client =
  env.POSTHOG_KEY && env.NODE_ENV === "production"
    ? new PostHog(env.POSTHOG_KEY, {
        host: env.POSTHOG_HOST || "https://us.i.posthog.com",
        flushAt: 20,
        flushInterval: 10_000,
      })
    : null;

export const isAnalyticsEnabled = (): boolean => client !== null;

/**
 * Captures a server event. `distinctId` must be a user id (or a tenant
 * fallback), never an email, phone, or customer name.
 */
export const captureServerEvent = (
  distinctId: string,
  event: string,
  properties: Record<string, unknown> = {},
): void => {
  if (!client) return;
  client.capture({
    distinctId,
    event,
    properties: {
      ...properties,
      app: "ownashop-server",
      environment: env.NODE_ENV,
    },
  });
};

/** Flushes queued events; called from the graceful shutdown path. */
export const shutdownAnalytics = async (): Promise<void> => {
  await client?.shutdown(5_000).catch(() => undefined);
};
