import { v2 as cloudinary, type UploadApiOptions } from "cloudinary";
import { createHash } from "node:crypto";
import { env } from "./keys.js";
import logger from "./logger.js";
import { PRODUCT_IMAGE_WIDTHS, PRODUCT_THUMBNAIL_SIZE } from "../types/product.js";

export const CLOUDINARY_SETUP_MESSAGE =
  "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_SECRET_KEY in server/.env.";

export const isCloudinaryConfigured = () =>
  Boolean(
    env.CLOUDINARY_CLOUD_NAME?.trim() &&
      env.CLOUDINARY_API_KEY?.trim() &&
      env.CLOUDINARY_SECRET_KEY?.trim(),
  );

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_SECRET_KEY,
  secure: true,
});

/**
 * Cloudinary's Node SDK rejects with plain objects (for example
 * `{ message: "cloud_name is disabled", http_code: 401 }`), not always with an
 * Error instance or a nested `error.message`. Handle every known shape so the
 * logs never collapse to "Unknown error".
 */
export function getUploadErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const detail = error as {
      message?: unknown;
      error?: unknown;
      http_code?: unknown;
    };

    if (typeof detail.message === "string") {
      return detail.http_code
        ? `${detail.message} (HTTP ${detail.http_code})`
        : detail.message;
    }
    if (typeof detail.error === "string") return detail.error;
    if (detail.error && typeof detail.error === "object") {
      const nested = detail.error as { message?: unknown };
      if (typeof nested.message === "string") return nested.message;
    }
  }
  if (error instanceof Error) return error.message;
  return "Unknown error";
}

/** Build optimized delivery URLs for a stored Cloudinary public ID. */
export const buildProductImageUrls = (publicId: string) => {
  const autoOptions = { secure: true } as const;
  return {
    url: cloudinary.url(publicId, {
      ...autoOptions,
      transformation: [{ fetch_format: "auto" }, { quality: "auto" }],
    }),
    srcSet: PRODUCT_IMAGE_WIDTHS.map(
      (width) =>
        `${cloudinary.url(publicId, {
          ...autoOptions,
          transformation: [
            { width, crop: "scale" },
            { fetch_format: "auto" },
            { quality: "auto" },
          ],
        })} ${width}w`,
    ).join(", "),
    thumbnailUrl: cloudinary.url(publicId, {
      ...autoOptions,
      transformation: [
        {
          width: PRODUCT_THUMBNAIL_SIZE,
          height: PRODUCT_THUMBNAIL_SIZE,
          crop: "fill",
          gravity: "auto",
        },
        { fetch_format: "auto" },
        { quality: "auto" },
      ],
    }),
  };
};

export const uploadToCloudinary = async (
  file: string,
  options: Partial<UploadApiOptions> = {},
) => {
  if (!isCloudinaryConfigured()) throw new Error(CLOUDINARY_SETUP_MESSAGE);

  try {
    // Deterministic public_id from content — identical uploads overwrite the
    // same asset instead of creating orphaned duplicates (idempotent).
    const publicId = createHash("sha256").update(file).digest("hex");
    const defaultOptions: UploadApiOptions = {
      folder: "Ownashop",
      public_id: publicId,
      overwrite: true,
      invalidate: true,
      resource_type: "auto",
      secure: true,
      ...options,
    };

    const uploadResponse = await cloudinary.uploader.upload(
      file,
      defaultOptions,
    );

    // Build optimized delivery URLs from the stored public ID so existing
    // products can be backfilled with the exact same URLs later.
    const { url, srcSet, thumbnailUrl } = buildProductImageUrls(
      uploadResponse.public_id,
    );

    return {
      mediaUrl: url,
      publicId: uploadResponse.public_id,
      srcSet,
      thumbnailUrl,
    };
  } catch (error) {
    const message = getUploadErrorMessage(error);
    logger.error({ err: error, message }, `Upload failed: ${message}`);
    throw new Error(`Upload failed: ${message}`);
  }
};

/**
 * List assets in a Cloudinary folder, one page at a time. Used by the
 * abandoned-upload sweep to find images that were never claimed by a product.
 */
export const listUploadResources = async (
  prefix: string,
  maxResults = 500,
  nextCursor?: string,
) => {
  if (!isCloudinaryConfigured()) throw new Error(CLOUDINARY_SETUP_MESSAGE);

  const result = await cloudinary.api.resources({
    type: "upload",
    prefix,
    max_results: maxResults,
    ...(nextCursor ? { next_cursor: nextCursor } : {}),
  });

  const resources = result.resources as Array<{
    public_id: string;
    created_at: string;
  }>;
  return {
    resources: resources.map((resource) => ({
      publicId: resource.public_id,
      createdAt: resource.created_at,
    })),
    nextCursor: result.next_cursor as string | undefined,
  };
};

export const deleteFromCloudinary = async (publicId: string) => {
  if (!isCloudinaryConfigured()) throw new Error(CLOUDINARY_SETUP_MESSAGE);

  try {
    const result = await cloudinary.uploader.destroy(publicId);
    return result;
  } catch (error) {
    const message = getUploadErrorMessage(error);
    logger.error({ err: error, message }, `Deletion failed: ${message}`);
    throw new Error(`Deletion failed: ${message}`);
  }
};
