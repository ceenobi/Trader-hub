import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import { subscriptionCheckoutSchema } from "../libs/validations.js";
import { runCronWithHeartbeat } from "../libs/cron-heartbeat.js";
import { paystackProvider } from "../services/paystack.provider.js";
import { processInvoicePaymentEvent } from "../services/invoice-payment.service.js";
import { processChargebackEvent } from "../services/chargeback.service.js";
import { recordWebhookDelivery } from "../services/webhook.service.js";
import {
  aggregateWebhookResults,
  normalizedEventName,
  sanitizeEventName,
} from "../libs/webhook-outcome.js";
import type { WebhookProcessorResult } from "../types/webhook.js";
import {
  getSubscriptionPlans,
  expireStaleSubscriptions,
  getSubscriptionCheckoutStatus,
  getTenantSubscription,
  initiateSubscriptionCheckout,
  processProviderPaymentEvent,
  startTenantTrial,
  cancelTenantSubscriptionService,
  resumeTenantSubscriptionService,
  createSubscriptionCardLinkService,
  listSubscriptionPaymentsService,
  SubscriptionServiceError,
} from "../services/subscription.service.js";

export const getSubscriptionPlansController = tryCatchFn(
  async (_req: Request, res: Response) =>
    sendSuccessResponse(res, 200, {
      success: true,
      message: "Subscription plans retrieved.",
      body: getSubscriptionPlans(),
    }),
);

export const expireSubscriptionsController = tryCatchFn(
  async (_req: Request, res: Response) => {
    // Secret is verified by verifyCronSecret on the route.
    const result = await runCronWithHeartbeat("subscriptions", () =>
      expireStaleSubscriptions(),
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Subscription expiry sweep completed",
      body: result,
    });
  },
);

export const getCurrentSubscriptionController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await getTenantSubscription(tenant.id);
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Subscription retrieved.",
      body: result,
    });
  },
);

export const startTrialController = tryCatchFn(
  async (req: Request, res: Response) => {
    const userId = req.session.userId;
    const tenant = req.tenant;
    if (!userId || !tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    try {
      const { planId } = subscriptionCheckoutSchema.parse(req.body);
      const result = await startTenantTrial(tenant.id, userId, planId);
      return sendSuccessResponse(res, 201, {
        success: true,
        message: "Your 7-day free trial is ready.",
        body: result,
      });
    } catch (error) {
      if (error instanceof SubscriptionServiceError) {
        return sendErrorResponse(res, error.statusCode, error.message);
      }
      throw error;
    }
  },
);

export const createSubscriptionCheckoutController = tryCatchFn(
  async (req: Request, res: Response) => {
    const userId = req.session.userId;
    const tenant = req.tenant;
    if (!userId || !tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    try {
      const { planId, returnTo } = subscriptionCheckoutSchema.parse(req.body);
      const result = await initiateSubscriptionCheckout(
        tenant.id,
        userId,
        planId,
        paystackProvider,
        returnTo,
      );
      return sendSuccessResponse(res, 200, {
        success: true,
        message: "Subscription checkout is ready.",
        body: result,
      });
    } catch (error) {
      if (error instanceof SubscriptionServiceError) {
        return sendErrorResponse(res, error.statusCode, error.message);
      }
      throw error;
    }
  },
);

export const getSubscriptionCheckoutStatusController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    try {
      const reference = req.params.reference;
      if (typeof reference !== "string") {
        return sendErrorResponse(res, 400, "Invalid checkout reference.");
      }
      const result = await getSubscriptionCheckoutStatus(
        tenant.id,
        reference,
        paystackProvider,
      );
      return sendSuccessResponse(res, 200, {
        success: true,
        message: "Subscription checkout status retrieved.",
        body: result,
      });
    } catch (error) {
      if (error instanceof SubscriptionServiceError) {
        return sendErrorResponse(res, error.statusCode, error.message);
      }
      throw error;
    }
  },
);

export const paystackWebhookController = tryCatchFn(
  async (req: Request, res: Response) => {
    if (!process.env.PAYSTACK_SECRET_KEY) {
      return sendErrorResponse(
        res,
        503,
        "Paystack webhooks are not configured.",
      );
    }

    const signature = req.header("x-paystack-signature");
    if (!req.rawBody || !signature) {
      return sendErrorResponse(res, 400, "Invalid Paystack webhook request.");
    }
    if (!paystackProvider.verifyWebhookSignature(req.rawBody, signature)) {
      return sendErrorResponse(res, 401, "Invalid Paystack webhook signature.");
    }

    const event = paystackProvider.normalizeWebhookEvent(req.body);
    if (!event) {
      // Validly signed but unsupported: acknowledge and record one ignored row.
      const rawName =
        req.body && typeof req.body === "object" && "event" in req.body
          ? (req.body as { event?: unknown }).event
          : undefined;
      await recordWebhookDelivery({
        eventType: sanitizeEventName(rawName),
        outcome: "ignored",
      });
      return sendSuccessResponse(res, 200, {
        success: true,
        message: "Webhook received.",
        body: { received: true },
      });
    }

    const results: WebhookProcessorResult[] = [];
    const fallbackEventType = normalizedEventName(event.type);
    try {
      results.push(await processProviderPaymentEvent(event, paystackProvider));
      // Invoice payments share the same provider event; the handler ignores
      // references that are not invoice payments.
      results.push(await processInvoicePaymentEvent(event));
      // Chargebacks are separate: they reopen invoices and can pause a trader's
      // online payments. Also a no-op for references we did not issue.
      results.push(await processChargebackEvent(event));
    } catch (error) {
      // One error row, then preserve the existing 500 propagation.
      const summary = aggregateWebhookResults(results, fallbackEventType);
      await recordWebhookDelivery({
        eventType: summary.eventType,
        reference: summary.reference,
        tenantId: summary.tenantId,
        outcome: "error",
      });
      throw error;
    }

    const summary = aggregateWebhookResults(results, fallbackEventType);
    await recordWebhookDelivery(summary);

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Webhook received.",
      body: { received: true },
    });
  },
);

export const listSubscriptionPaymentsController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const payments = await listSubscriptionPaymentsService(tenant.id);
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Billing history retrieved.",
      body: payments,
    });
  },
);

export const cancelSubscriptionController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await cancelTenantSubscriptionService(tenant.id);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { accessUntil: result.accessUntil },
    });
  },
);

export const resumeSubscriptionController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await resumeTenantSubscriptionService(tenant.id);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { accessUntil: result.accessUntil },
    });
  },
);

export const createCardLinkController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await createSubscriptionCardLinkService(tenant.id);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Card update link created.",
      body: { url: result.url },
    });
  },
);
