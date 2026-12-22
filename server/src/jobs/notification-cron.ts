import logger from "../config/logger.js";
import invoiceModel from "../models/invoice.model.js";
import productModel from "../models/product.model.js";
import purchaseOrderModel from "../models/purchase-order.model.js";
import stockTransferModel from "../models/stock-transfer.model.js";
import storeModel from "../models/store.model.js";
import { createNotification } from "../services/notification-feed.service.js";
import { productNeedsStockAttention } from "../libs/stock-attention.js";
import { DEFAULT_LOW_STOCK_THRESHOLD } from "../types/store.js";

type NotificationCronResult = {
  overdueInvoices: number;
  overdueTransfers: number;
  overduePurchaseOrders: number;
  lowStockProducts: number;
};

/** `2026-W50`, so a product alerts at most once a week, not once a day. */
const isoWeekKey = (date: Date): string => {
  const copy = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = copy.getUTCDay() || 7;
  copy.setUTCDate(copy.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((copy.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
  return `${copy.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
};

/**
 * Turns continuous states into inbox history: invoices that slipped past
 * their due date, and products that stayed low on stock. Both are also shown
 * live as attention items; these rows are the audit trail.
 */
export const runNotificationCron = async (): Promise<NotificationCronResult> => {
  const result: NotificationCronResult = {
    overdueInvoices: 0,
    overdueTransfers: 0,
    overduePurchaseOrders: 0,
    lowStockProducts: 0,
  };
  const now = new Date();
  const week = isoWeekKey(now);

  try {
    const overdue = await invoiceModel
      .find({
        status: { $in: ["sent", "partial"] },
        dueDate: { $lt: now },
        balanceKobo: { $gt: 0 },
      })
      .select("_id tenantId storeId number customerSnapshot")
      .lean();

    for (const invoice of overdue) {
      await createNotification({
        tenantId: invoice.tenantId,
        storeId: invoice.storeId.toString(),
        type: "invoice_overdue",
        title: `Invoice ${invoice.number} is overdue`,
        message: `${invoice.customerSnapshot.name} · the due date has passed`,
        href: `/dashboard/invoices/${invoice._id.toString()}`,
        dedupeKey: `invoice_overdue:${invoice._id.toString()}`,
      });
      result.overdueInvoices++;
    }

    const overdueTransfers = await stockTransferModel
      .find({
        status: "in_transit",
        expectedArrivalAt: { $lt: now },
      })
      .select("_id tenantId fromStoreId toStoreId reference")
      .lean();

    for (const transfer of overdueTransfers) {
      await createNotification({
        tenantId: transfer.tenantId,
        storeId: transfer.toStoreId.toString(),
        type: "transfer_overdue",
        title: `Transfer ${transfer.reference} is overdue`,
        message:
          "The expected arrival date has passed. Check the delivery and receive the stock.",
        href: `/dashboard/transfers/${transfer._id.toString()}`,
        dedupeKey: `transfer_overdue:${transfer._id.toString()}`,
      });
      result.overdueTransfers++;
    }

    const overduePurchaseOrders = await purchaseOrderModel
      .find({
        status: { $in: ["ordered", "partially_received"] },
        expectedAt: { $lt: now },
      })
      .select("_id tenantId storeId reference supplierSnapshot expectedAt")
      .lean();

    for (const order of overduePurchaseOrders) {
      await createNotification({
        tenantId: order.tenantId,
        storeId: order.storeId.toString(),
        type: "purchase_order_overdue",
        title: `Purchase order ${order.reference} is overdue`,
        message: `${order.supplierSnapshot.name} · the expected delivery date has passed`,
        href: `/dashboard/purchase-orders/${order._id.toString()}`,
        dedupeKey: `purchase_order_overdue:${order._id.toString()}`,
      });
      result.overduePurchaseOrders++;
    }

    const stores = await storeModel
      .find({ archivedAt: { $exists: false } })
      .select("_id lowStockThreshold")
      .lean();
    const thresholds = new Map(
      stores.map((store) => [
        store._id.toString(),
        store.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
      ]),
    );

    const products = await productModel
      .find({ archivedAt: { $exists: false } })
      .select("_id tenantId name stockByLocation reorderPoints")
      .lean();

    for (const product of products) {
      const rowsByStore = new Map<
        string,
        NonNullable<typeof product.stockByLocation>
      >();
      for (const row of product.stockByLocation ?? []) {
        if ((row.condition ?? "new") !== "new") continue;
        const storeKey = row.storeId.toString();
        const list = rowsByStore.get(storeKey) ?? [];
        list.push(row);
        rowsByStore.set(storeKey, list);
      }

      let alerted = false;
      for (const [storeId, rows] of rowsByStore) {
        const needsAttention = productNeedsStockAttention(
          {
            stockByLocation: rows,
            reorderPoints: product.reorderPoints,
          },
          thresholds,
          DEFAULT_LOW_STOCK_THRESHOLD,
        ).needsAttention;
        if (!needsAttention) continue;

        alerted = true;
        await createNotification({
          tenantId: product.tenantId,
          storeId,
          type: "low_stock",
          title: `${product.name} is low on stock`,
          message: "Check the product page for locations that need a restock.",
          href: `/dashboard/products/${product._id.toString()}/${encodeURIComponent(product.name)}`,
          dedupeKey: `low_stock:${product._id.toString()}:${storeId}:${week}`,
        });
      }
      if (alerted) result.lowStockProducts++;
    }

    logger.info(result, "Notification cron complete");
    return result;
  } catch (error) {
    logger.error({ err: error }, "Notification cron failed");
    return result;
  }
};

export { isoWeekKey };
