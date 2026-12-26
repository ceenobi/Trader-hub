import type { Request, Response } from "express";
import { startEmailCron } from "../jobs/emailcron.js";
import { purgeStaleAccounts } from "../jobs/retention.js";
import { sendSuccessResponse } from "../libs/response-handlers.js";
import tryCatchFn from "../libs/tryCatchFn.js";
import { runCronWithHeartbeat } from "../libs/cron-heartbeat.js";

export const checkEmailCron = tryCatchFn(
	async (_req: Request, res: Response) => {
		// Secret is verified by verifyCronSecret on the route.
		const body = await runCronWithHeartbeat("email", async () => {
			const email = await startEmailCron();
			// Retention is cheap and indexed; piggyback on the existing schedule so
			// no extra external cron configuration is required.
			const retention = await purgeStaleAccounts();
			return { email, retention };
		});

		return sendSuccessResponse(res, 200, {
			success: true,
			message: "Email cron job completed",
			body,
		});
	},
);