/**
 * Backfill optimized Cloudinary delivery URLs on existing product images.
 *
 * Run once after deploying the optimized image URLs:
 *   npm run migrate:product-images
 *   npm run migrate:product-images -- --dry-run
 *
 * Idempotent: every image with a public ID is rebuilt from that ID, so
 * re-running produces the same urls. Images without a public ID are skipped.
 */
import mongoose from "mongoose";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import {
  buildProductImageUrls,
  CLOUDINARY_SETUP_MESSAGE,
  isCloudinaryConfigured,
} from "../config/upload.js";
import productModel, { type ProductImage } from "../models/product.model.js";

const dryRun = process.argv.includes("--dry-run");

const run = async () => {
  if (!isCloudinaryConfigured()) throw new Error(CLOUDINARY_SETUP_MESSAGE);

  await mongoose.connect(env.MONGO_URI, { dbName: env.DB_NAME });

  let productsScanned = 0;
  let productsUpdated = 0;
  let imagesUpdated = 0;
  let imagesSkipped = 0;

  const cursor = productModel
    .find({ "images.0": { $exists: true } })
    .select("_id images")
    .lean()
    .cursor();

  for await (const product of cursor) {
    productsScanned++;
    const images = (product.images ?? []) as ProductImage[];
    let changed = false;

    const updatedImages = images.map((image) => {
      if (!image?.publicId) {
        imagesSkipped++;
        return image;
      }

      const urls = buildProductImageUrls(image.publicId);
      if (
        image.url === urls.url &&
        image.srcSet === urls.srcSet &&
        image.thumbnailUrl === urls.thumbnailUrl
      ) {
        return image;
      }

      changed = true;
      imagesUpdated++;
      return { ...image, ...urls };
    });

    if (!changed || dryRun) continue;

    await productModel.updateOne(
      { _id: product._id },
      { $set: { images: updatedImages } },
    );
    productsUpdated++;
  }

  logger.info(
    { dryRun, productsScanned, productsUpdated, imagesUpdated, imagesSkipped },
    "Product image URL backfill complete",
  );
  await mongoose.disconnect();
};

run().catch(async (error) => {
  logger.error({ err: error }, "Product image URL backfill failed");
  await mongoose.disconnect().catch(() => undefined);
  process.exitCode = 1;
});
