import { Router } from "express";
import { trialLifecycleWorkflow } from "./trial-lifecycle.js";
import { paymentDunningWorkflow } from "./payment-dunning.js";
import { invoiceReminderWorkflow } from "./invoice-reminders.js";

const router = Router();

router.post("/trial-lifecycle", trialLifecycleWorkflow);
router.post("/payment-dunning", paymentDunningWorkflow);
router.post("/invoice-reminders", invoiceReminderWorkflow);

export default router;
