import type { Request, Response } from "express";
import { startLowStockCron } from "../jobs/lowstockcron.js";
import { sendSuccessResponse } from "../libs/response-handlers.js";
import tryCatchFn from "../libs/tryCatchFn.js";
import { runCronWithHeartbeat } from "../libs/cron-heartbeat.js";

export const checkLowStockCron = tryCatchFn(
  async (_req: Request, res: Response) => {
    // Secret is verified by verifyCronSecret on the route.
    const result = await runCronWithHeartbeat("low-stock", () =>
      startLowStockCron(),
    );
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Low-stock cron job completed",
      body: result,
    });
  },
);
