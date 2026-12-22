import { Types } from "mongoose";
import invoiceModel from "../models/invoice.model.js";
import productModel from "../models/product.model.js";
import stockTransferModel from "../models/stock-transfer.model.js";
import storeModel from "../models/store.model.js";
import { DEFAULT_LOW_STOCK_THRESHOLD } from "../types/store.js";
import type { TenantRole } from "../types/tenant.js";
import { summariseStockAttention } from "../libs/stock-attention.js";
import { getTenantSubscription } from "./subscription.service.js";
import {
  isStoreInScope,
  scopeStoreFilter,
  type StoreScope,
} from "../libs/store-scope.js";

export type NotificationTone = "urgent" | "warning" | "info";

/** A nav destination a notification belongs to. */
export type NotificationNavKey =
  | "invoices"
  | "transfers"
  | "products"
  | "settings";

export type AppNotification = {
  id: string;
  navKey: NotificationNavKey;
  title: string;
  description: string;
  href: string;
  count: number;
  tone: NotificationTone;
};

type StockProduct = {
  stockByLocation?: Array<{
    storeId: Types.ObjectId;
    quantity: number;
    condition?: string;
  }>;
  reorderPoints?: Array<{ storeId: Types.ObjectId; value: number }>;
};

const countStockAttention = async (
  tenantId: Types.ObjectId,
  scope: StoreScope,
): Promise<{ attention: number; out: number; low: number }> => {
  const [stores, products] = await Promise.all([
    storeModel
      .find({
        tenantId,
        archivedAt: { $exists: false },
        ...scopeStoreFilter(scope, "_id"),
      })
      .select("_id lowStockThreshold")
      .lean(),
    productModel
      .find({ tenantId, archivedAt: { $exists: false } })
      .select("stockByLocation reorderPoints")
      .lean<StockProduct[]>()
      .then((rows) =>
        scope === null
          ? rows
          : rows.map((product) => ({
              stockByLocation: product.stockByLocation?.filter((row) =>
                isStoreInScope(scope, row.storeId.toString()),
              ),
              reorderPoints: product.reorderPoints?.filter((point) =>
                isStoreInScope(scope, point.storeId.toString()),
              ),
            })),
      ),
  ]);
  const thresholds = new Map(
    stores.map((store) => [
      store._id.toString(),
      store.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
    ]),
  );

  return summariseStockAttention(
    products,
    thresholds,
    DEFAULT_LOW_STOCK_THRESHOLD,
  );
};
/**
 * In-app notifications derived from the business's current state, so badges
 * always match reality and cannot go stale like unread event rows would.
 * Each item is actionable: it links to the page where the work happens.
 */
export const listNotificationsService = async (
  tenantId: string,
  actorRole: TenantRole,
  scope: StoreScope = null,
): Promise<AppNotification[]> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const now = new Date();
  const scopedStoreObjectIds =
    scope === null
      ? null
      : scope
          .filter((id) => Types.ObjectId.isValid(id))
          .map((id) => new Types.ObjectId(id));

  const [overdueInvoices, openTransfers, stock, subscription] =
    await Promise.all([
      invoiceModel.countDocuments({
        tenantId: tenantObjectId,
        status: { $in: ["sent", "partial"] },
        dueDate: { $lt: now },
        balanceKobo: { $gt: 0 },
        ...scopeStoreFilter(scope),
      }),
      stockTransferModel.countDocuments({
        tenantId: tenantObjectId,
        status: { $in: ["requested", "in_transit"] },
        ...(scopedStoreObjectIds !== null && {
          $or: [
            { fromStoreId: { $in: scopedStoreObjectIds } },
            { toStoreId: { $in: scopedStoreObjectIds } },
          ],
        }),
      }),
      countStockAttention(tenantObjectId, scope),
      getTenantSubscription(tenantId),
    ]);

  const notifications: AppNotification[] = [];

  // Billing is the owner's job; other roles never see its badge or notice.
  if (
    actorRole === "owner" &&
    (subscription.status === "past_due" || subscription.status === "expired")
  ) {
    notifications.push({
      id: "billing",
      navKey: "settings",
      title:
        subscription.status === "past_due"
          ? "A subscription payment is due"
          : "Your subscription has ended",
      description:
        "Reads still work, but new products, invoices, and transfers are blocked until you renew.",
      href: "/dashboard/settings/billing",
      count: 1,
      tone: "urgent",
    });
  } else if (subscription.status === "trialing" && subscription.trialEndsAt) {
    const daysLeft = Math.ceil(
      (subscription.trialEndsAt.getTime() - now.getTime()) / 86_400_000,
    );
    if (daysLeft <= 3) {
      notifications.push({
        id: "trial",
        navKey: "settings",
        title:
          daysLeft <= 0
            ? "Your free trial ends today"
            : `Your free trial ends in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`,
        description: "Choose a plan to keep making changes without a pause.",
        href: "/dashboard/settings/billing",
        count: 1,
        tone: "warning",
      });
    }
  }

  if (openTransfers > 0) {
    notifications.push({
      id: "transfers",
      navKey: "transfers",
      title: `${openTransfers} transfer${openTransfers === 1 ? "" : "s"} need${openTransfers === 1 ? "s" : ""} attention`,
      description: "Start delivery or receive stock that is on the way.",
      href: "/dashboard/transfers",
      count: openTransfers,
      tone: "warning",
    });
  }

  if (overdueInvoices > 0) {
    notifications.push({
      id: "invoices",
      navKey: "invoices",
      title: `${overdueInvoices} overdue invoice${overdueInvoices === 1 ? "" : "s"}`,
      description: "The due date has passed and money is still owed.",
      href: "/dashboard/invoices",
      count: overdueInvoices,
      tone: "warning",
    });
  }

  if (stock.attention > 0) {
    notifications.push({
      id: "stock",
      navKey: "products",
      title: `${stock.attention} product${stock.attention === 1 ? "" : "s"} need${stock.attention === 1 ? "s" : ""} stock attention`,
      description: [
        stock.out > 0 && `${stock.out} out of stock`,
        stock.low > 0 && `${stock.low} running low`,
      ]
        .filter(Boolean)
        .join(" · "),
      href: "/dashboard/products",
      count: stock.attention,
      tone: stock.out > 0 ? "urgent" : "info",
    });
  }

  return notifications;
};
