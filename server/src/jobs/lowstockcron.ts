import logger from "../config/logger.js";
import {
  describeRunOut,
  isStockAtRisk,
  velocityWindowStart,
} from "../libs/sales-velocity.js";
import productModel from "../models/product.model.js";
import storeModel from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";
import { queueEmail } from "../services/email.service.js";
import {
  estimateProductLocations,
  getSoldIndex,
} from "../services/sales-velocity.service.js";
import {
  DEFAULT_LEAD_TIME_DAYS,
  DEFAULT_LOW_STOCK_THRESHOLD,
} from "../types/store.js";

const ALERT_INTERVAL_MS = 24 * 60 * 60 * 1000;

type LowStockCronResult = {
  scanned: number;
  alerted: number;
  skipped: number;
  failed: number;
};

/**
 * Low-stock alerts with a sales-velocity escape hatch. A location alerts when
 * it is empty, when it sits at or under its threshold, or when the current
 * sales rate will exhaust it before a restock arrives (the location's lead
 * time). Products without enough history still use the plain threshold.
 * A product gets at most one email per day, tracked by lastLowStockAlertAt.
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
      .select("tenantId _id lowStockThreshold leadTimeDays")
      .lean();
    const thresholds = new Map<string, number>(
      stores.map((store) => [
        store._id.toString(),
        typeof store.lowStockThreshold === "number"
          ? store.lowStockThreshold
          : DEFAULT_LOW_STOCK_THRESHOLD,
      ]),
    );
    const leadTimes = new Map<string, number>(
      stores.map((store) => [
        store._id.toString(),
        typeof store.leadTimeDays === "number" && store.leadTimeDays > 0
          ? store.leadTimeDays
          : DEFAULT_LEAD_TIME_DAYS,
      ]),
    );

    const products = await productModel
      .find({ archivedAt: { $exists: false } })
      .select(
        "_id tenantId name sellingUnit stockByLocation reorderPoints quantityInStock lastLowStockAlertAt createdAt",
      )
      .lean();

    // Units sold per product and location over the velocity window, in one
    // pass rather than one aggregation per product.
    const soldIndex = await getSoldIndex({ since: velocityWindowStart() });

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
      // A per-product reorder point overrides the store threshold.
      const productThresholds = new Map([...thresholds, ...reorderPoints]);

      let needsAttention = false;
      const detailLines: string[] = [];
      for (const location of estimateProductLocations({
        product,
        soldIndex,
        thresholds: productThresholds,
        leadTimes,
      })) {
        const { storeId, quantity, threshold, leadTimeDays, estimate } =
          location;

        if (isStockAtRisk({ quantity, threshold, leadTimeDays, estimate })) {
          needsAttention = true;
          detailLines.push(
            `<li>Location ${storeId}: ${quantity} left (${describeRunOut(
              estimate,
              product.sellingUnit ?? "unit",
            )}, threshold ${threshold}, restock takes ${leadTimeDays} day${
              leadTimeDays === 1 ? "" : "s"
            })</li>`,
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
          ? await authUserModel.findById(tenant.owner).select("email").lean()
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
