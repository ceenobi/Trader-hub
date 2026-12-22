import { serve } from "@upstash/workflow/express";
import {
  DUNNING_ATTEMPT_DAYS,
  dunningShouldContinue,
} from "../libs/workflow-logic.js";
import subscriptionModel from "../models/subscription.model.js";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";
import { BILLING_PLANS } from "../types/subscription.js";
import { EmailService } from "../services/email.service.js";

type DunningPayload = { tenantId: string };

const getOwner = async (tenantId: string) => {
  const tenant = await tenantModel.findById(tenantId).select("owner").lean();
  if (!tenant?.owner) return null;
  return authUserModel.findById(tenant.owner).select("email name").lean();
};

/**
 * Payment-failure dunning: remind on days 1, 3, and 5 after a failed renewal,
 * stopping as soon as the plan is paid (the webhook cancels this run too).
 */
export const paymentDunningWorkflow = serve<DunningPayload>(
  async (context) => {
    const { tenantId } = context.requestPayload;
    let waited = 0;

    for (const [index, day] of DUNNING_ATTEMPT_DAYS.entries()) {
      const waitDays = day - waited;
      waited = day;

      await context.sleep(
        `wait ${waitDays} day(s) before reminder ${index + 1}`,
        waitDays * 24 * 60 * 60,
      );
      const outcome = await context.run(
        `dunning reminder ${index + 1}`,
        async () => {
          const subscription = await subscriptionModel.findOne({
            tenant: tenantId,
          });
          if (!subscription || !dunningShouldContinue(subscription)) {
            return "stop";
          }
          const owner = await getOwner(tenantId);
          if (owner?.email) {
            await EmailService.sendDunningEmail({
              to: owner.email,
              attempt: index + 1,
              planName:
                BILLING_PLANS[subscription.planId]?.label ??
                subscription.planId,
              tenantId,
            });
          }
          return "sent";
        },
      );

      if (outcome === "stop") return;
    }
  },
);
