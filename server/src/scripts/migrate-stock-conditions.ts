/**
 * Backfill the `condition` field on legacy product stock rows.
 *
 * Rows created before stock conditions existed have no `condition` field and
 * implicitly hold sellable ("new") stock. Array filters that match
 * `condition: "new"` do not match those rows, which made stock transfers and
 * adjustments silently no-op.
 *
 * Run once against an existing database:
 *   npm run migrate:stock-conditions
 *   npm run migrate:stock-conditions -- --dry-run
 *
 * Idempotent: only rows without a condition are touched.
 */
import mongoose from "mongoose";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import productModel from "../models/product.model.js";

const dryRun = process.argv.includes("--dry-run");

const run = async () => {
  await mongoose.connect(env.MONGO_URI, { dbName: env.DB_NAME });

  const legacyRowFilter = { "stockByLocation.condition": { $exists: false } };
  const legacyVariantFilter = {
    variants: { $type: "array" as const },
    "variants.stockByLocation.condition": { $exists: false },
  };
  const productsWithRows = await productModel.countDocuments({
    $or: [legacyRowFilter, legacyVariantFilter],
  });
  logger.info(
    `${dryRun ? "[dry-run] " : ""}${productsWithRows} product(s) have stock rows without a condition.`,
  );

  if (!dryRun) {
    const rows = await productModel.updateMany(
      legacyRowFilter,
      { $set: { "stockByLocation.$[stock].condition": "new" } },
      { arrayFilters: [{ "stock.condition": { $exists: false } }] },
    );
    const variantRows = await productModel.updateMany(
      legacyVariantFilter,
      {
        $set: {
          "variants.$[variant].stockByLocation.$[stock].condition": "new",
        },
      },
      {
        arrayFilters: [
          {
            "variant.stockByLocation.condition": { $exists: false },
          },
          { "stock.condition": { $exists: false } },
        ],
      },
    );
    logger.info(
      `Updated ${rows.modifiedCount} product(s) and ${variantRows.modifiedCount} product(s) with variants.`,
    );
  }

  await mongoose.disconnect();
};

run().catch(async (error) => {
  logger.error(error, "Stock condition migration failed");
  await mongoose.disconnect();
  process.exit(1);
});
