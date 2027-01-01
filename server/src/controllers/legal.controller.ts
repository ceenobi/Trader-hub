import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import { sendSuccessResponse } from "../libs/response-handlers.js";
import { getBetaAgreementStatusService } from "../services/legal.service.js";

export const getBetaAgreementController = tryCatchFn(
  async (_req: Request, res: Response) => {
    const active = getBetaAgreementStatusService();
    if (!active.enabled) {
      return sendSuccessResponse(res, 200, {
        success: true,
        message: "Beta agreement retrieved.",
        body: { enabled: false as const },
      });
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Beta agreement retrieved.",
      body: active,
    });
  },
);
