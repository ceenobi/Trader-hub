import { Router } from "express";
import { getProfitReportController, exportReportCsvController } from "../controllers/report.controller.js";
import { profitReportQuerySchema, reportExportQuerySchema } from "../libs/validations.js";
import {
  requireTenant,
  requireTenantRole,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";
import { validateQuery } from "../middlewares/schema.middleware.js";

const router = Router();

// Cost and margin are owner/manager information, like on products.
router.get(
  "/profit",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
  validateQuery(profitReportQuerySchema),
  getProfitReportController,
);

// Exports are plain business data (no cost), so every team role can read them.
router.get(
  "/export",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  validateQuery(reportExportQuerySchema),
  exportReportCsvController,
);

export default router;