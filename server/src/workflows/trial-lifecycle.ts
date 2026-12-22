import { serve } from "@upstash/workflow/express";
import logger from "../config/logger.js";
import {
  TRIAL_REMINDER_DAYS,
  trialEnded,
  trialReminderDue,
} from "../libs/workflow-logic.js";
import subscriptionModel from "../models/subscription.model.js";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";
import { BILLING_PLANS } from "../types/subscription.js";
import { EmailService } from "../services/email.service.js";
import { expireStaleSubscriptions } from "../services/subscription.service.js";

type TrialPayload = { tenantId: string; trialEndsAt: string };

const getOwner = async (tenantId: string) => {
  const tenant = await tenantModel.findById(tenantId).select("owner").lean();
  if (!tenant?.owner) return null;
  return authUserModel.findById(tenant.owner).select("email name").lean();
};

/**
 * Trial lifecycle: remind two days before the end, then close the trial when
 * it ends. Every step re-reads the subscription, so a payment (which changes
 * the status and cancels this run) wins over the email.
 */
export const trialLifecycleWorkflow = serve<TrialPayload>(
  async (context) => {
    const { tenantId, trialEndsAt } = context.requestPayload;
    const endsAt = new Date(trialEndsAt);
    const reminderAt = new Date(
      endsAt.getTime() - TRIAL_REMINDER_DAYS * 24 * 60 * 60 * 1000,
    );

    if (reminderAt.getTime() > Date.now()) {
      await context.sleepUntil("wait for the trial reminder", reminderAt);
      await context.run("send the trial reminder", async () => {
        const subscription = await subscriptionModel.findOne({
          tenant: tenantId,
        });
        if (!subscription || !trialReminderDue(subscription, new Date())) {
          return "skipped";
        }
        const owner = await getOwner(tenantId);
        if (owner?.email) {
          await EmailService.sendTrialEndingEmail({
            to: owner.email,
            daysLeft: TRIAL_REMINDER_DAYS,
            planName:
              BILLING_PLANS[subscription.planId]?.label ?? subscription.planId,
            tenantId,
          });
        }
        return "sent";
      });
    }

    if (endsAt.getTime() > Date.now()) {
      await context.sleepUntil("wait for the trial to end", endsAt);
    }
    await context.run("close the trial", async () => {
      const subscription = await subscriptionModel.findOne({
        tenant: tenantId,
      });
      if (!subscription || !trialEnded(subscription, new Date())) {
        return "skipped";
      }
      const owner = await getOwner(tenantId);
      if (owner?.email) {
        await EmailService.sendTrialEndedEmail({ to: owner.email, tenantId });
      }
      await expireStaleSubscriptions(new Date());
      logger.info({ tenantId }, "Trial lifecycle workflow closed a trial");
      return "sent";
    });
  },
);
