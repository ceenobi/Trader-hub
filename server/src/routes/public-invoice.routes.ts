import { Router } from "express";
import {
  publicInvoicePageController,
  publicInvoicePaymentController,
} from "../controllers/public-invoice.controller.js";
import { customRateLimiter } from "../middlewares/ratelimit.middleware.js";

const router = Router();

// Public page: generous per-IP limit protects checkout initialization from
// abuse without locking out a market full of customers behind one network.
router.use(customRateLimiter(120, 15));

router.get("/:token", publicInvoicePageController);
router.post("/:token/pay", publicInvoicePaymentController);

export default router;
