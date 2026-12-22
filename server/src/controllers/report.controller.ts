import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import { sendSuccessResponse } from "../libs/response-handlers.js";
import { getProfitReportService, exportReportCsvService } from "../services/report.service.js";
import type { PaymentRange } from "../libs/payment-metrics.js";
import type { CsvDataset } from "../services/report.service.js";

export const getProfitReportController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      res.status(401).json({ success: false, message: "Access denied." });
      return;
    }

    // The route already restricts this to owner/manager.
    const report = await getProfitReportService(
      tenant.id,
      (req.query.range as PaymentRange | undefined) ?? "month",
      tenant.storeIds,
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Profit report retrieved.",
      body: report,
    });
  },
);

export const exportReportCsvController = tryCatchFn(
  async (req: Request, res: Response) => {
    const tenant = req.tenant;
    if (!tenant) {
      res.status(401).json({ success: false, message: "Access denied." });
      return;
    }

    const dataset = (req.query.dataset as CsvDataset | undefined) ?? "invoices";
    const range = (req.query.range as PaymentRange | undefined) ?? "month";
    const { csv, filename } = await exportReportCsvService({
      tenantId: tenant.id,
      dataset,
      range,
      scope: tenant.storeIds,
    });

    res.set({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    });
    res.send(csv);
  },
);
