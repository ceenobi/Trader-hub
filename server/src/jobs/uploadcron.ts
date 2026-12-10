import logger from "../config/logger.js";
import { deleteFromCloudinary, listUploadResources } from "../config/upload.js";
import productModel from "../models/product.model.js";
import { PRODUCT_UPLOAD_FOLDER } from "../types/product.js";

const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 500;

/**
 * Delete product images that were uploaded but never claimed by a product.
 * Called by GET /cron-uploads. Only assets older than 24 hours are touched,
 * so an in-flight upload or form submission is never swept.
 */
export const startUploadCron = async (): Promise<{
  scanned: number;
  deleted: number;
  failed: number;
}> => {
  let scanned = 0;
  let deleted = 0;
  let failed = 0;
  let nextCursor: string | undefined;

  try {
    const claimed = await productModel.distinct("images.publicId");
    const claimedIds = new Set<string>(claimed);
    const cutoff = Date.now() - ORPHAN_AGE_MS;

    do {
      const page = await listUploadResources(
        `${PRODUCT_UPLOAD_FOLDER}/`,
        PAGE_SIZE,
        nextCursor,
      );

      for (const resource of page.resources) {
        scanned++;
        if (Date.parse(resource.createdAt) > cutoff) continue;
        if (claimedIds.has(resource.publicId)) continue;
        try {
          await deleteFromCloudinary(resource.publicId);
          deleted++;
        } catch (error) {
          failed++;
          logger.error(
            { err: error, publicId: resource.publicId },
            "Upload cleanup: failed to delete abandoned image",
          );
        }
      }

      nextCursor = page.nextCursor;
    } while (nextCursor);

    logger.info(
      { scanned, deleted, failed },
      "Upload cleanup cron: batch complete",
    );
    return { scanned, deleted, failed };
  } catch (error) {
    logger.error({ err: error }, "Upload cleanup cron failed");
    return { scanned, deleted, failed };
  }
};
