import { Router } from "express";
import {
  createSubscriptionCheckoutController,
  getSubscriptionPlansController,
  getSubscriptionCheckoutStatusController,
  getCurrentSubscriptionController,
  startTrialController,
  listSubscriptionPaymentsController,
  cancelSubscriptionController,
  resumeSubscriptionController,
  createCardLinkController,
} from "../controllers/subscription.controller.js";
import { subscriptionCheckoutSchema } from "../libs/validations.js";
import {
  requireTenant,
  requireTenantRole,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";
import { validateFormData } from "../middlewares/schema.middleware.js";

const router = Router();

router.get("/plans", getSubscriptionPlansController);

router.get(
  "/current",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  getCurrentSubscriptionController,
);

router.get(
  "/payments",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  listSubscriptionPaymentsController,
);

router.post(
  "/cancel",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner"),
  cancelSubscriptionController,
);

router.post(
  "/resume",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner"),
  resumeSubscriptionController,
);

router.post(
  "/card-link",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner"),
  createCardLinkController,
);

router.post(
  "/trial",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner"),
  validateFormData(subscriptionCheckoutSchema),
  startTrialController,
);

router.post(
  "/checkout",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner"),
  validateFormData(subscriptionCheckoutSchema),
  createSubscriptionCheckoutController,
);

router.get(
  "/checkout/:reference",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner"),
  getSubscriptionCheckoutStatusController,
);

export default router;
