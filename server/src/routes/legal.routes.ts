import { Router } from "express";
import { getBetaAgreementController } from "../controllers/legal.controller.js";
import { noStore } from "../middlewares/cache.middleware.js";

const router = Router();

router.get("/beta-agreement", noStore, getBetaAgreementController);

export default router;
