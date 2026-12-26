import type { Request, Response } from "express";
import {
	CLOUDINARY_SETUP_MESSAGE,
	deleteFromCloudinary,
	isCloudinaryConfigured,
	uploadToCloudinary,
} from "../config/upload.js";
import logger from "../config/logger.js";
import { startUploadCron } from "../jobs/uploadcron.js";
import {
	sendErrorResponse,
	sendSuccessResponse,
} from "../libs/response-handlers.js";
import tryCatchFn from "../libs/tryCatchFn.js";
import { runCronWithHeartbeat } from "../libs/cron-heartbeat.js";
import {
	LEGACY_PRODUCT_UPLOAD_FOLDER,
	PRODUCT_UPLOAD_FOLDER,
} from "../types/product.js";
import {
	BUSINESS_UPLOAD_FOLDER,
	LEGACY_BUSINESS_UPLOAD_FOLDER,
} from "../types/store.js";
import { randomUUID } from "node:crypto";

export const uploadFile = tryCatchFn(async (req: Request, res: Response) => {
	const tenant = req.tenant;
	if (!tenant) {
		return sendErrorResponse(res, 401, "Access denied. Please log in.");
	}

	const { files, draftId, purpose } = req.body;
	if (!files || files.length === 0) {
		return sendErrorResponse(res, 400, "No files uploaded");
	}
	if (!isCloudinaryConfigured()) {
		return sendErrorResponse(res, 503, CLOUDINARY_SETUP_MESSAGE);
	}

	const isBusinessLogo = purpose === "business-logo";
	if (isBusinessLogo && files.length !== 1) {
		return sendErrorResponse(res, 400, "Upload one logo at a time.");
	}

	// The folder and public IDs are derived from the session tenant — never
	// accepted from the client — so users cannot write into each other's assets.
	const folder = isBusinessLogo
		? `${BUSINESS_UPLOAD_FOLDER}/${tenant.id}`
		: `${PRODUCT_UPLOAD_FOLDER}/${tenant.id}`;
	const publicIdPrefix = isBusinessLogo
		? `logo/${randomUUID()}`
		: draftId;
	const results = await Promise.allSettled(
		files.map((file: string, index: number) =>
			uploadToCloudinary(file, {
				folder,
				public_id: `${publicIdPrefix}/${index}`,
				resource_type: "image",
			}).then(({ mediaUrl, publicId, srcSet, thumbnailUrl }) => ({
				url: mediaUrl,
				publicId,
				position: index,
				srcSet,
				thumbnailUrl,
			})),
		),
	);

	const uploadedFiles = results
		.filter(
			(result): result is PromiseFulfilledResult<{
				url: string;
				publicId: string;
				position: number;
				srcSet: string;
				thumbnailUrl: string;
			}> => result.status === "fulfilled",
		)
		.map((result) => result.value);

	if (uploadedFiles.length !== files.length) {
		results.forEach((result, index) => {
			if (result.status === "rejected") {
				logger.error(
					{ err: result.reason, draftId, index },
					"Product image upload failed",
				);
			}
		});
		// Remove the successful uploads so a retry does not leave orphans.
		await Promise.allSettled(
			uploadedFiles.map((file) => deleteFromCloudinary(file.publicId)),
		);
		return sendErrorResponse(
			res,
			502,
			"One or more images could not be uploaded. Please try again.",
		);
	}

	return sendSuccessResponse(res, 200, {
		success: true,
		message: "Files uploaded successfully",
		body: uploadedFiles,
	});
});

export const deleteFile = tryCatchFn(async (req: Request, res: Response) => {
	const tenant = req.tenant;
	if (!tenant) {
		return sendErrorResponse(res, 401, "Access denied. Please log in.");
	}

	const { mediaIds } = req.body;
	const allowedPrefixes = [
		`${PRODUCT_UPLOAD_FOLDER}/${tenant.id}/`,
		`${BUSINESS_UPLOAD_FOLDER}/${tenant.id}/`,
		`${LEGACY_PRODUCT_UPLOAD_FOLDER}/${tenant.id}/`,
		`${LEGACY_BUSINESS_UPLOAD_FOLDER}/${tenant.id}/`,
	];
	const results = await Promise.all(
		mediaIds.map(async (id: string) => {
			if (!allowedPrefixes.some((prefix) => id.startsWith(prefix))) {
				return { publicId: id, deleted: false };
			}
			try {
				const result = await deleteFromCloudinary(id);
				return {
					publicId: id,
					deleted: result.result === "ok" || result.result === "not found",
				};
			} catch {
				return { publicId: id, deleted: false };
			}
		}),
	);

	return sendSuccessResponse(res, 200, {
		success: true,
		message: "Media deletion processed",
		body: results,
	});
});

export const checkUploadCron = tryCatchFn(
	async (_req: Request, res: Response) => {
		// Secret is verified by verifyCronSecret on the route.
		const result = await runCronWithHeartbeat("uploads", () =>
			startUploadCron(),
		);
		return sendSuccessResponse(res, 200, {
			success: true,
			message: "Upload cleanup cron job completed",
			body: result,
		});
	},
);
