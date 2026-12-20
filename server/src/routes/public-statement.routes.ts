import { Router } from "express";
import { publicStatementPageController } from "../controllers/public-statement.controller.js";
import { customRateLimiter } from "../middlewares/ratelimit.middleware.js";

const router = Router();

// Same generous per-IP limit as the public bill: a market full of customers
// can share one network without being locked out.
router.use(customRateLimiter(120, 15));

router.get("/:customerId/:token", publicStatementPageController);

export default router;
