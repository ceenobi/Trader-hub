import { Types } from "mongoose";
import logger from "../config/logger.js";
import {
  WebhookEvent,
  type WebhookOutcome,
} from "../models/webhook-event.model.js";
import { sanitizeEventName } from "../libs/webhook-outcome.js";

/**
 * Shared webhook outcome model lives in `models/webhook-event.model.ts`.
 * Kept re-exported here for callers that already import the service path.
 */
export {
  WebhookEvent,
  WEBHOOK_OUTCOMES,
  type IWebhookEvent,
  type WebhookOutcome,
} from "../models/webhook-event.model.js";

/**
 * Best-effort delivery capture. Never stores raw payloads or secrets, and a
 * failed write logs a warning instead of changing the webhook response.
 */
export const recordWebhookDelivery = async (input: {
  eventType: string;
  outcome: WebhookOutcome;
  reference?: string;
  tenantId?: string;
}): Promise<void> => {
  try {
    const tenantId =
      input.tenantId && Types.ObjectId.isValid(input.tenantId)
        ? new Types.ObjectId(input.tenantId)
        : undefined;
    await WebhookEvent.create({
      provider: "paystack",
      eventType: sanitizeEventName(input.eventType),
      outcome: input.outcome,
      ...(input.reference ? { reference: input.reference.slice(0, 100) } : {}),
      ...(tenantId ? { tenantId } : {}),
    });
  } catch (error) {
    logger.warn({ err: error }, "Webhook delivery record failed");
  }
};
