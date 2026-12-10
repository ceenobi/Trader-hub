import logger from "../config/logger.js";
import productModel from "../models/product.model.js";
import storeModel from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import userModel from "../models/user.model.js";
import { queueEmail } from "../services/email.service.js";
import { DEFAULT_LOW_STOCK_THRESHOLD } from "../types/store.js";

const ALERT_INTERVAL_MS = 24 * 60 * 60 * 1000;

type LowStockCronResult = {
  scanned: number;
  alerted: number;
  skipped: number;
  failed: number;
};

/**
 * Threshold-based low-stock alerts. True velocity/lead-time predictions need
 * sales history, which is not modelled yet. A product gets at most one email
 * per day, tracked by lastLowStockAlertAt.
 */
export const startLowStockCron = async (): Promise<LowStockCronResult> => {
  const result: LowStockCronResult = {
    scanned: 0,
    alerted: 0,
    skipped: 0,
    failed: 0,
  };

  try {
    const stores = await storeModel
      .find({})
      .select("tenantId _id lowStockThreshold")
      .lean();
    const thresholds = new Map<string, number>(
      stores.map((store) => [
        store._id.toString(),
        typeof store.lowStockThreshold === "number"
          ? store.lowStockThreshold
          : DEFAULT_LOW_STOCK_THRESHOLD,
      ]),
    );

    const products = await productModel
      .find({ archivedAt: { $exists: false } })
      .select(
        "_id tenantId name stockByLocation reorderPoints quantityInStock lastLowStockAlertAt",
      )
      .lean();

    const ownerEmails = new Map<string, string | null>();
    const cutoff = Date.now() - ALERT_INTERVAL_MS;

    for (const product of products) {
      result.scanned++;
      const tenantId = product.tenantId.toString();
      const reorderPoints = new Map(
        (
          product as unknown as {
            reorderPoints?: Array<{ storeId: { toString(): string }; value: number }>;
          }
        ).reorderPoints?.map((point) => [
          point.storeId.toString(),
          point.value,
        ]) ?? [],
      );
      const rows = (product.stockByLocation ?? []) as Array<{
        storeId: { toString(): string };
        quantity: number;
        condition?: string;
      }>;

      let needsAttention = false;
      const detailLines: string[] = [];
      for (const row of rows) {
        if ((row.condition ?? "new") !== "new") continue;
        const storeId = row.storeId.toString();
        const threshold =
          reorderPoints.get(storeId) ??
          thresholds.get(storeId) ??
          DEFAULT_LOW_STOCK_THRESHOLD;
        if (row.quantity === 0 || row.quantity <= threshold) {
          needsAttention = true;
          detailLines.push(
            `<li>Location ${storeId}: ${row.quantity} left (threshold ${threshold})</li>`,
          );
        }
      }

      if (!needsAttention) {
        result.skipped++;
        continue;
      }
      if (
        product.lastLowStockAlertAt &&
        product.lastLowStockAlertAt.getTime() > cutoff
      ) {
        result.skipped++;
        continue;
      }

      if (!ownerEmails.has(tenantId)) {
        const tenant = await tenantModel
          .findById(product.tenantId)
          .select("owner")
          .lean();
        const owner = tenant
          ? await userModel.findById(tenant.owner).select("email").lean()
          : null;
        ownerEmails.set(tenantId, owner?.email ?? null);
      }
      const email = ownerEmails.get(tenantId);
      if (!email) {
        result.skipped++;
        continue;
      }

      try {
        await queueEmail(
          email,
          `Low stock: ${product.name}`,
          `<p><strong>${product.name}</strong> needs attention.</p><ul>${detailLines.join("")}</ul>`,
        );
        await productModel.updateOne(
          { _id: product._id },
          { $set: { lastLowStockAlertAt: new Date() } },
        );
        result.alerted++;
      } catch (error) {
        result.failed++;
        logger.error(
          { err: error, productId: product._id },
          "Low-stock alert failed",
        );
      }
    }

    logger.info(result, "Low-stock cron complete");
    return result;
  } catch (error) {
    logger.error({ err: error }, "Low-stock cron failed");
    return result;
  }
};
