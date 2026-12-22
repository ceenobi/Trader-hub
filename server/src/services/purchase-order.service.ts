import { Types } from "mongoose";
import type { z } from "zod";
import { bumpListGeneration } from "../libs/cache.js";
import { findStockBinLocation } from "../libs/pick-list.js";
import {
  RESTOCK_SUGGESTION_LIMIT,
  describeRestockNeed,
  planRestockQuantity,
  restockUrgencyRank,
} from "../libs/restock.js";
import {
  computePurchaseOrderTotals,
  formatPurchaseOrderReference,
  planPurchaseOrderCancellation,
  planPurchaseOrderReceipt,
  planPurchaseOrderReturn,
  purchaseOrderProgress,
} from "../libs/purchase-order.js";
import { velocityWindowStart } from "../libs/sales-velocity.js";
import {
  applyStockDelta,
  readStockQuantity,
  refreshProductSummary,
  resolveStockVariantKey,
} from "../libs/stock-levels.js";
import type {
  cancelPurchaseOrderSchema,
  createPurchaseOrderSchema,
  listPurchaseOrdersQuerySchema,
  receivePurchaseOrderSchema,
  returnPurchaseOrderSchema,
  updatePurchaseOrderSchema,
} from "../libs/validations.js";
import productModel from "../models/product.model.js";
import purchaseOrderModel, {
  type IPurchaseOrder,
  type PurchaseOrderItem,
} from "../models/purchase-order.model.js";
import StockAdjustment from "../models/stock-adjustment.model.js";
import storeModel from "../models/store.model.js";
import supplierModel from "../models/supplier.model.js";
import tenantModel from "../models/tenant.model.js";
import {
  DEFAULT_LEAD_TIME_DAYS,
  DEFAULT_LOW_STOCK_THRESHOLD,
} from "../types/store.js";
import type { RestockSuggestion } from "../types/purchase-order.js";
import { recordAudit } from "./audit.service.js";
import { logLocationActivity } from "./location-activity.service.js";
import {
  estimateProductLocations,
  getSoldIndex,
} from "./sales-velocity.service.js";
import {
  isStoreInScope,
  scopeStoreFilter,
  storeAccessDenied,
  type StoreScope,
} from "../libs/store-scope.js";

type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;
type UpdatePurchaseOrderInput = z.infer<typeof updatePurchaseOrderSchema>;
type ReceivePurchaseOrderInput = z.infer<typeof receivePurchaseOrderSchema>;
type ReturnPurchaseOrderInput = z.infer<typeof returnPurchaseOrderSchema>;
type CancelPurchaseOrderInput = z.infer<typeof cancelPurchaseOrderSchema>;
type ListPurchaseOrdersQuery = z.infer<typeof listPurchaseOrdersQuerySchema>;

type ServiceError = { success: false; status: number; message: string };

export type PurchaseOrderListItem = {
  _id: string;
  reference: string;
  supplier: { _id: string; name: string };
  store: { _id: string; location: string };
  status: string;
  itemCount: number;
  orderedQuantity: number;
  receivedQuantity: number;
  subtotalKobo: number;
  expectedAt?: Date;
  createdAt: Date;
};

export type PurchaseOrderDetailItem = {
  productId: string;
  variantKey: string | null;
  name: string;
  sku: string | null;
  quantity: number;
  receivedQuantity: number;
  returnedQuantity: number;
  returnableQuantity: number;
  cancelledQuantity: number;
  remainingQuantity: number;
  unitCostKobo: number;
  lineTotalKobo: number;
  /** Current shelf/bin at the delivery location, when one is set. */
  binLocation: string | null;
};

export type PurchaseOrderDetail = {
  _id: string;
  reference: string;
  status: string;
  supplier: {
    _id: string;
    name: string;
    phone: string;
    email?: string;
  };
  store: { _id: string; location: string; shop: string };
  items: PurchaseOrderDetailItem[];
  subtotalKobo: number;
  note?: string;
  expectedAt?: Date;
  orderedAt?: Date;
  receivedAt?: Date;
  cancelledAt?: Date;
  cancelReason?: string;
  createdAt: Date;
  progress: { ordered: number; received: number; percent: number };
};

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const serializeDetail = async (
  order: IPurchaseOrder,
): Promise<PurchaseOrderDetail> => {
  const [store, products] = await Promise.all([
    storeModel
      .findOne({ _id: order.storeId, tenantId: order.tenantId })
      .select("store.location store.shop")
      .lean(),
    productModel
      .find({
        _id: { $in: order.items.map((item) => item.productId) },
        tenantId: order.tenantId,
      })
      .select("stockByLocation variants")
      .lean(),
  ]);
  const productById = new Map(
    products.map((product) => [product._id.toString(), product]),
  );

  return {
    _id: order._id.toString(),
    reference: order.reference,
    status: order.status,
    supplier: {
      _id: order.supplierId.toString(),
      name: order.supplierSnapshot.name,
      phone: order.supplierSnapshot.phone,
      ...(order.supplierSnapshot.email && {
        email: order.supplierSnapshot.email,
      }),
    },
    store: {
      _id: order.storeId.toString(),
      location: store?.store?.location ?? "Location",
      shop: store?.store?.shop ?? "shop",
    },
    items: order.items.map((item) => {
      const product = productById.get(item.productId.toString());
      const receivedQuantity = item.receivedQuantity ?? 0;
      const returnedQuantity = item.returnedQuantity ?? 0;
      const cancelledQuantity = item.cancelledQuantity ?? 0;
      return {
        productId: item.productId.toString(),
        variantKey: item.variantKey ?? null,
        name: item.name,
        sku: item.sku ?? null,
        quantity: item.quantity,
        receivedQuantity,
        returnedQuantity,
        returnableQuantity: Math.max(0, receivedQuantity - returnedQuantity),
        cancelledQuantity,
        remainingQuantity: Math.max(
          0,
          item.quantity - receivedQuantity - cancelledQuantity,
        ),
        unitCostKobo: item.unitCostKobo,
        lineTotalKobo: item.lineTotalKobo,
        binLocation: product
          ? (findStockBinLocation(
              product,
              order.storeId.toString(),
              item.variantKey,
            ) ?? null)
          : null,
      };
    }),
    subtotalKobo: order.subtotalKobo,
    ...(order.note && { note: order.note }),
    ...(order.expectedAt && { expectedAt: order.expectedAt }),
    ...(order.orderedAt && { orderedAt: order.orderedAt }),
    ...(order.receivedAt && { receivedAt: order.receivedAt }),
    ...(order.cancelledAt && { cancelledAt: order.cancelledAt }),
    ...(order.cancelReason && { cancelReason: order.cancelReason }),
    createdAt: order.createdAt,
    progress: purchaseOrderProgress(order.items),
  };
};

/**
 * Turns validated input lines into snapshots. Costs fall back to the
 * product/variant cost so the trader can create an order without typing a
 * price for every line.
 */
const resolvePurchaseOrderLines = async (
  tenantId: Types.ObjectId,
  items: CreatePurchaseOrderInput["items"],
): Promise<{ success: true; lines: PurchaseOrderItem[] } | ServiceError> => {
  const productIds = [...new Set(items.map((item) => item.productId))];
  if (productIds.some((id) => !Types.ObjectId.isValid(id))) {
    return { success: false, status: 400, message: "Invalid product." };
  }

  const products = await productModel.find({
    _id: { $in: productIds.map((id) => new Types.ObjectId(id)) },
    tenantId,
    archivedAt: { $exists: false },
  });
  if (products.length !== productIds.length) {
    return {
      success: false,
      status: 404,
      message: "One of the products was not found.",
    };
  }
  const byId = new Map(
    products.map((product) => [product._id.toString(), product]),
  );

  const lines: PurchaseOrderItem[] = [];
  for (const item of items) {
    const product = byId.get(item.productId)!;
    const variant = item.variantKey
      ? product.variants.find(
          (entry: { key: string }) => entry.key === item.variantKey,
        )
      : product.variants[0];
    if (item.variantKey && !variant) {
      return {
        success: false,
        status: 400,
        message: `That variant of ${product.name} was not found.`,
      };
    }
    const variantKey = variant?.key ?? "default";
    const unitCostKobo =
      item.unitCostKobo ??
      variant?.costPriceKobo ??
      product.costPriceKobo ??
      0;

    lines.push({
      productId: product._id,
      ...(variantKey !== "default" && { variantKey }),
      name: product.name,
      ...(variant?.sku && { sku: variant.sku }),
      quantity: item.quantity,
      receivedQuantity: 0,
      returnedQuantity: 0,
      cancelledQuantity: 0,
      unitCostKobo,
      lineTotalKobo: unitCostKobo * item.quantity,
    });
  }

  return { success: true, lines };
};

const findSupplier = async (
  tenantId: Types.ObjectId,
  supplierId: string,
) => {
  if (!Types.ObjectId.isValid(supplierId)) return null;
  return supplierModel.findOne({
    _id: new Types.ObjectId(supplierId),
    tenantId,
    isActive: true,
  });
};

const findStore = async (tenantId: Types.ObjectId, storeId: string) => {
  if (!Types.ObjectId.isValid(storeId)) return null;
  return storeModel.findOne({
    _id: new Types.ObjectId(storeId),
    tenantId,
    archivedAt: { $exists: false },
  });
};

const nextPurchaseOrderReference = async (tenantId: Types.ObjectId) => {
  const tenant = await tenantModel
    .findOneAndUpdate(
      { _id: tenantId },
      { $inc: { purchaseOrderSequence: 1 } },
      { returnDocument: "after" },
    )
    .select("purchaseOrderSequence")
    .lean();
  return formatPurchaseOrderReference(tenant?.purchaseOrderSequence ?? 1);
};

export const createPurchaseOrderService = async (
  tenantId: string,
  userId: string,
  input: CreatePurchaseOrderInput,
  scope: StoreScope = null,
): Promise<{ success: true; purchaseOrder: PurchaseOrderDetail } | ServiceError> => {
  if (!isStoreInScope(scope, input.storeId)) {
    return storeAccessDenied();
  }
  const tenantObjectId = new Types.ObjectId(tenantId);
  const [supplier, store] = await Promise.all([
    findSupplier(tenantObjectId, input.supplierId),
    findStore(tenantObjectId, input.storeId),
  ]);
  if (!supplier) {
    return { success: false, status: 404, message: "Supplier not found." };
  }
  if (!store) {
    return { success: false, status: 404, message: "Location not found." };
  }

  const resolved = await resolvePurchaseOrderLines(
    tenantObjectId,
    input.items,
  );
  if (!resolved.success) return resolved;

  const { subtotalKobo } = computePurchaseOrderTotals(resolved.lines);
  const reference = await nextPurchaseOrderReference(tenantObjectId);
  const order = await purchaseOrderModel.create({
    tenantId: tenantObjectId,
    reference,
    supplierId: supplier._id,
    supplierSnapshot: {
      name: supplier.name,
      phone: supplier.phone,
      ...(supplier.email && { email: supplier.email }),
    },
    storeId: store._id,
    status: input.status,
    items: resolved.lines,
    subtotalKobo,
    ...(input.note && { note: input.note }),
    ...(input.expectedAt && { expectedAt: input.expectedAt }),
    ...(input.status === "ordered" && { orderedAt: new Date() }),
    createdBy: new Types.ObjectId(userId),
  });

  await recordAudit({
    tenantId,
    actorId: userId,
    storeId: store._id.toString(),
    action: "purchase_order_created",
    targetType: "purchase_order",
    targetId: order._id.toString(),
    summary: `Created ${reference} for ${supplier.name}`,
    metadata: {
      status: order.status,
      lineCount: order.items.length,
      subtotalKobo,
    },
  });

  return { success: true, purchaseOrder: await serializeDetail(order) };
};

export const listPurchaseOrdersService = async (
  tenantId: string,
  query: ListPurchaseOrdersQuery,
  scope: StoreScope = null,
) => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const filter: Record<string, unknown> = {
    tenantId: tenantObjectId,
    ...scopeStoreFilter(scope),
  };
  if (query.status) filter.status = query.status;
  if (query.supplierId) {
    filter.supplierId = new Types.ObjectId(query.supplierId);
  }
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ reference: pattern }, { "supplierSnapshot.name": pattern }];
  }

  const [orders, total] = await Promise.all([
    purchaseOrderModel
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    purchaseOrderModel.countDocuments(filter),
  ]);

  const storeIds = [...new Set(orders.map((order) => order.storeId.toString()))];
  const stores =
    storeIds.length > 0
      ? await storeModel
          .find({ _id: { $in: storeIds.map((id) => new Types.ObjectId(id)) } })
          .select("store.location")
          .lean()
      : [];
  const storeById = new Map(
    stores.map((store) => [store._id.toString(), store]),
  );

  const totalPages = Math.max(1, Math.ceil(total / query.limit));
  return {
    orders: orders.map((order): PurchaseOrderListItem => {
      const progress = purchaseOrderProgress(order.items);
      return {
        _id: order._id.toString(),
        reference: order.reference,
        supplier: {
          _id: order.supplierId.toString(),
          name: order.supplierSnapshot.name,
        },
        store: {
          _id: order.storeId.toString(),
          location:
            storeById.get(order.storeId.toString())?.store?.location ??
            "Location",
        },
        status: order.status,
        itemCount: order.items.length,
        orderedQuantity: progress.ordered,
        receivedQuantity: progress.received,
        subtotalKobo: order.subtotalKobo,
        ...(order.expectedAt && { expectedAt: order.expectedAt }),
        createdAt: order.createdAt,
      };
    }),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext: query.page < totalPages,
      hasPrev: query.page > 1,
    },
  };
};

export const getPurchaseOrderService = async (
  tenantId: string,
  purchaseOrderId: string,
  scope: StoreScope = null,
): Promise<{ success: true; purchaseOrder: PurchaseOrderDetail } | ServiceError> => {
  if (!Types.ObjectId.isValid(purchaseOrderId)) {
    return { success: false, status: 400, message: "Invalid purchase order." };
  }
  const order = await purchaseOrderModel.findOne({
    _id: new Types.ObjectId(purchaseOrderId),
    tenantId: new Types.ObjectId(tenantId),
  });
  if (!order || !isStoreInScope(scope, order.storeId.toString())) {
    return { success: false, status: 404, message: "Purchase order not found." };
  }
  return { success: true, purchaseOrder: await serializeDetail(order) };
};

export const updatePurchaseOrderService = async (
  tenantId: string,
  userId: string,
  purchaseOrderId: string,
  input: UpdatePurchaseOrderInput,
  scope: StoreScope = null,
): Promise<{ success: true; purchaseOrder: PurchaseOrderDetail } | ServiceError> => {
  if (!Types.ObjectId.isValid(purchaseOrderId)) {
    return { success: false, status: 400, message: "Invalid purchase order." };
  }
  const tenantObjectId = new Types.ObjectId(tenantId);
  const order = await purchaseOrderModel.findOne({
    _id: new Types.ObjectId(purchaseOrderId),
    tenantId: tenantObjectId,
  });
  if (!order || !isStoreInScope(scope, order.storeId.toString())) {
    return { success: false, status: 404, message: "Purchase order not found." };
  }
  if (input.storeId && !isStoreInScope(scope, input.storeId)) {
    return storeAccessDenied();
  }
  if (order.status !== "draft") {
    return {
      success: false,
      status: 409,
      message: "Only draft purchase orders can be edited.",
    };
  }

  if (input.supplierId) {
    const supplier = await findSupplier(tenantObjectId, input.supplierId);
    if (!supplier) {
      return { success: false, status: 404, message: "Supplier not found." };
    }
    order.supplierId = supplier._id;
    order.supplierSnapshot = {
      name: supplier.name,
      phone: supplier.phone,
      ...(supplier.email && { email: supplier.email }),
    };
  }
  if (input.storeId) {
    const store = await findStore(tenantObjectId, input.storeId);
    if (!store) {
      return { success: false, status: 404, message: "Location not found." };
    }
    order.storeId = store._id;
  }
  if (input.items) {
    const resolved = await resolvePurchaseOrderLines(
      tenantObjectId,
      input.items,
    );
    if (!resolved.success) return resolved;
    order.items = resolved.lines;
    order.subtotalKobo = computePurchaseOrderTotals(resolved.lines).subtotalKobo;
  }
  if (input.note !== undefined) order.note = input.note || undefined;
  if (input.expectedAt !== undefined) {
    order.expectedAt = input.expectedAt;
  }
  await order.save();

  await recordAudit({
    tenantId,
    actorId: userId,
    storeId: order.storeId.toString(),
    action: "purchase_order_updated",
    targetType: "purchase_order",
    targetId: order._id.toString(),
    summary: `Updated ${order.reference}`,
  });

  return { success: true, purchaseOrder: await serializeDetail(order) };
};

export const orderPurchaseOrderService = async (
  tenantId: string,
  userId: string,
  purchaseOrderId: string,
  scope: StoreScope = null,
): Promise<{ success: true; purchaseOrder: PurchaseOrderDetail } | ServiceError> => {
  if (!Types.ObjectId.isValid(purchaseOrderId)) {
    return { success: false, status: 400, message: "Invalid purchase order." };
  }
  const order = await purchaseOrderModel.findOne({
    _id: new Types.ObjectId(purchaseOrderId),
    tenantId: new Types.ObjectId(tenantId),
  });
  if (!order || !isStoreInScope(scope, order.storeId.toString())) {
    return { success: false, status: 404, message: "Purchase order not found." };
  }
  if (order.status !== "draft") {
    return {
      success: false,
      status: 409,
      message: "This purchase order has already been sent to the supplier.",
    };
  }

  order.status = "ordered";
  order.orderedAt = new Date();
  await order.save();

  await recordAudit({
    tenantId,
    actorId: userId,
    storeId: order.storeId.toString(),
    action: "purchase_order_ordered",
    targetType: "purchase_order",
    targetId: order._id.toString(),
    summary: `Marked ${order.reference} as ordered`,
  });

  return { success: true, purchaseOrder: await serializeDetail(order) };
};

export const receivePurchaseOrderService = async (
  tenantId: string,
  userId: string,
  purchaseOrderId: string,
  input: ReceivePurchaseOrderInput,
  scope: StoreScope = null,
): Promise<{ success: true; purchaseOrder: PurchaseOrderDetail } | ServiceError> => {
  if (!Types.ObjectId.isValid(purchaseOrderId)) {
    return { success: false, status: 400, message: "Invalid purchase order." };
  }
  const tenantObjectId = new Types.ObjectId(tenantId);
  const order = await purchaseOrderModel.findOne({
    _id: new Types.ObjectId(purchaseOrderId),
    tenantId: tenantObjectId,
  });
  if (!order || !isStoreInScope(scope, order.storeId.toString())) {
    return { success: false, status: 404, message: "Purchase order not found." };
  }
  if (order.status !== "ordered" && order.status !== "partially_received") {
    return {
      success: false,
      status: 409,
      message: "Only an ordered purchase order can receive stock.",
    };
  }

  const plan = planPurchaseOrderReceipt(order.items, input.items);
  if (!plan.success) {
    return { success: false, status: 400, message: plan.message };
  }

  // Load every product first so a missing product cannot leave a half-applied
  // receipt behind.
  const productIds = [
    ...new Set(
      plan.lines.map((line) =>
        order.items[line.index].productId.toString(),
      ),
    ),
  ];
  const products = await productModel.find({
    _id: { $in: productIds.map((id) => new Types.ObjectId(id)) },
    tenantId: tenantObjectId,
  });
  if (products.length !== productIds.length) {
    return {
      success: false,
      status: 409,
      message: "One of the products on this order is no longer available.",
    };
  }
  const productById = new Map(
    products.map((product) => [product._id.toString(), product]),
  );

  const adjustments: Array<Record<string, unknown>> = [];
  const touchedProducts = new Set<string>();
  let unitsReceived = 0;

  for (const line of plan.lines) {
    const item = order.items[line.index];
    const product = productById.get(item.productId.toString());
    if (!product) {
      return {
        success: false,
        status: 409,
        message: "One of the products on this order is no longer available.",
      };
    }
    const stockVariantKey = resolveStockVariantKey(product, item.variantKey);
    const previousQuantity = readStockQuantity(
      product,
      order.storeId,
      stockVariantKey,
      "new",
    );
    const applied = await applyStockDelta(
      tenantObjectId,
      item.productId,
      stockVariantKey,
      order.storeId,
      "new",
      line.quantity,
    );
    if (!applied) {
      return {
        success: false,
        status: 409,
        message: `Stock could not be added for ${item.name}.`,
      };
    }

    adjustments.push({
      tenantId: tenantObjectId,
      storeId: order.storeId,
      productId: item.productId,
      reason: "restock",
      previousQuantity,
      newQuantity: previousQuantity + line.quantity,
      delta: line.quantity,
      note: input.note
        ? `Received on ${order.reference}: ${input.note}`
        : `Received on ${order.reference}`,
      adjustedBy: new Types.ObjectId(userId),
      // Kept only for the record; stock math targets the variant row above.
      ...(stockVariantKey &&
        stockVariantKey !== "default" && { variantKey: stockVariantKey }),
    });
    touchedProducts.add(item.productId.toString());
    item.receivedQuantity += line.quantity;
    unitsReceived += line.quantity;
  }

  if (adjustments.length > 0) {
    await StockAdjustment.insertMany(adjustments);
  }
  for (const productId of touchedProducts) {
    await refreshProductSummary(
      tenantObjectId,
      new Types.ObjectId(productId),
    );
  }

  order.markModified("items");
  order.status = plan.status;
  if (plan.status === "received") {
    order.receivedAt = new Date();
  }
  await order.save();

  await logLocationActivity({
    tenantId,
    storeId: order.storeId,
    actorId: userId,
    type: "receipt",
    message: `Received ${unitsReceived} unit${unitsReceived === 1 ? "" : "s"} on ${order.reference}`,
    metadata: {
      purchaseOrderId: order._id.toString(),
      reference: order.reference,
      lines: plan.lines.length,
      units: unitsReceived,
    },
  });

  await bumpListGeneration("products");

  await recordAudit({
    tenantId,
    actorId: userId,
    storeId: order.storeId.toString(),
    action: "purchase_order_received",
    targetType: "purchase_order",
    targetId: order._id.toString(),
    summary: `Received ${unitsReceived} unit${unitsReceived === 1 ? "" : "s"} on ${order.reference}`,
    metadata: {
      status: order.status,
      lines: plan.lines.length,
    },
  });

  return { success: true, purchaseOrder: await serializeDetail(order) };
};

export const cancelPurchaseOrderService = async (
  tenantId: string,
  userId: string,
  purchaseOrderId: string,
  input: CancelPurchaseOrderInput,
  scope: StoreScope = null,
): Promise<{ success: true; purchaseOrder: PurchaseOrderDetail } | ServiceError> => {
  if (!Types.ObjectId.isValid(purchaseOrderId)) {
    return { success: false, status: 400, message: "Invalid purchase order." };
  }
  const order = await purchaseOrderModel.findOne({
    _id: new Types.ObjectId(purchaseOrderId),
    tenantId: new Types.ObjectId(tenantId),
  });
  if (!order || !isStoreInScope(scope, order.storeId.toString())) {
    return { success: false, status: 404, message: "Purchase order not found." };
  }
  if (order.status === "received" || order.status === "cancelled") {
    return {
      success: false,
      status: 409,
      message: "Only purchase orders with unreceived items can be cancelled.",
    };
  }
  if (input.items && order.status === "draft") {
    return {
      success: false,
      status: 400,
      message: "Draft purchase orders are cancelled in full.",
    };
  }

  const plan = planPurchaseOrderCancellation(order.items, input.items);
  if (!plan.success) {
    return { success: false, status: 400, message: plan.message };
  }

  let cancelledUnits = 0;
  for (const line of plan.lines) {
    const item = order.items[line.index];
    item.cancelledQuantity = (item.cancelledQuantity ?? 0) + line.quantity;
    cancelledUnits += line.quantity;
  }

  order.markModified("items");
  order.status = plan.status;
  const partial = plan.status !== "cancelled";
  if (!partial) {
    order.cancelledAt = new Date();
    if (input.reason) order.cancelReason = input.reason;
  }
  await order.save();

  await recordAudit({
    tenantId,
    actorId: userId,
    storeId: order.storeId.toString(),
    action: "purchase_order_cancelled",
    targetType: "purchase_order",
    targetId: order._id.toString(),
    summary: partial
      ? `Cancelled ${cancelledUnits} remaining unit${cancelledUnits === 1 ? "" : "s"} on ${order.reference}`
      : `Cancelled ${order.reference}`,
    metadata: {
      status: order.status,
      cancelledUnits,
      partial,
    },
  });

  return { success: true, purchaseOrder: await serializeDetail(order) };
};

export const returnPurchaseOrderService = async (
  tenantId: string,
  userId: string,
  purchaseOrderId: string,
  input: ReturnPurchaseOrderInput,
  scope: StoreScope = null,
): Promise<
  | { success: true; purchaseOrder: PurchaseOrderDetail; unitsReturned: number }
  | ServiceError
> => {
  if (!Types.ObjectId.isValid(purchaseOrderId)) {
    return { success: false, status: 400, message: "Invalid purchase order." };
  }
  const tenantObjectId = new Types.ObjectId(tenantId);
  const order = await purchaseOrderModel.findOne({
    _id: new Types.ObjectId(purchaseOrderId),
    tenantId: tenantObjectId,
  });
  if (!order || !isStoreInScope(scope, order.storeId.toString())) {
    return { success: false, status: 404, message: "Purchase order not found." };
  }
  const hasReturnableStock = order.items.some(
    (item: PurchaseOrderItem) =>
      (item.receivedQuantity ?? 0) - (item.returnedQuantity ?? 0) > 0,
  );
  if (!hasReturnableStock) {
    return {
      success: false,
      status: 409,
      message: "Only received stock can be returned to the supplier.",
    };
  }

  const plan = planPurchaseOrderReturn(order.items, input.items);
  if (!plan.success) {
    return { success: false, status: 400, message: plan.message };
  }

  const productIds = [
    ...new Set(
      plan.lines.map((line) => order.items[line.index].productId.toString()),
    ),
  ];
  const products = await productModel.find({
    _id: { $in: productIds.map((id) => new Types.ObjectId(id)) },
    tenantId: tenantObjectId,
  });
  if (products.length !== productIds.length) {
    return {
      success: false,
      status: 409,
      message: "One of the products on this order is no longer available.",
    };
  }
  const productById = new Map(
    products.map((product) => [product._id.toString(), product]),
  );

  type PlannedReturn = {
    line: (typeof plan.lines)[number];
    item: PurchaseOrderItem;
    stockVariantKey: string | undefined;
    previousQuantity: number;
  };
  const planned: PlannedReturn[] = [];
  const runningStock = new Map<string, number>();

  // Validate every line against current shelf stock before moving anything so
  // a user-entered over-return cannot leave a half-applied return behind.
  for (const line of plan.lines) {
    const item = order.items[line.index];
    const product = productById.get(item.productId.toString());
    if (!product) {
      return {
        success: false,
        status: 409,
        message: "One of the products on this order is no longer available.",
      };
    }
    const stockVariantKey = resolveStockVariantKey(product, item.variantKey);
    const stockKey = `${item.productId.toString()}:${stockVariantKey ?? "default"}`;
    const previousQuantity =
      runningStock.get(stockKey) ??
      readStockQuantity(product, order.storeId, stockVariantKey, "new");
    if (previousQuantity < line.quantity) {
      const available = Math.max(0, previousQuantity);
      return {
        success: false,
        status: 409,
        message: `Only ${available} unit${available === 1 ? "" : "s"} of ${item.name} ${available === 1 ? "is" : "are"} in stock at this location, so ${line.quantity} cannot be returned.`,
      };
    }
    runningStock.set(stockKey, previousQuantity - line.quantity);
    planned.push({
      line,
      item,
      stockVariantKey,
      previousQuantity,
    });
  }

  const adjustments: Array<Record<string, unknown>> = [];
  const touchedProducts = new Set<string>();
  let unitsReturned = 0;

  for (const entry of planned) {
    const { line, item, stockVariantKey, previousQuantity } = entry;
    const applied = await applyStockDelta(
      tenantObjectId,
      item.productId,
      stockVariantKey,
      order.storeId,
      "new",
      -line.quantity,
    );
    if (!applied) {
      return {
        success: false,
        status: 409,
        message: `Stock could not be removed for ${item.name}.`,
      };
    }

    adjustments.push({
      tenantId: tenantObjectId,
      storeId: order.storeId,
      productId: item.productId,
      reason: "supplier_return",
      previousQuantity,
      newQuantity: previousQuantity - line.quantity,
      delta: -line.quantity,
      note: input.reason
        ? `Returned on ${order.reference}: ${input.reason}`
        : `Returned on ${order.reference}`,
      adjustedBy: new Types.ObjectId(userId),
      ...(stockVariantKey &&
        stockVariantKey !== "default" && { variantKey: stockVariantKey }),
    });
    item.returnedQuantity = (item.returnedQuantity ?? 0) + line.quantity;
    touchedProducts.add(item.productId.toString());
    unitsReturned += line.quantity;
  }

  if (adjustments.length > 0) {
    await StockAdjustment.insertMany(adjustments);
  }
  for (const productId of touchedProducts) {
    await refreshProductSummary(
      tenantObjectId,
      new Types.ObjectId(productId),
    );
  }

  order.markModified("items");
  await order.save();

  await logLocationActivity({
    tenantId,
    storeId: order.storeId,
    actorId: userId,
    type: "supplier_return",
    message: `Returned ${unitsReturned} unit${unitsReturned === 1 ? "" : "s"} to ${order.supplierSnapshot.name} from ${order.reference}`,
    metadata: {
      purchaseOrderId: order._id.toString(),
      reference: order.reference,
      lines: planned.length,
      units: unitsReturned,
    },
  });

  await bumpListGeneration("products");

  await recordAudit({
    tenantId,
    actorId: userId,
    storeId: order.storeId.toString(),
    action: "purchase_order_returned",
    targetType: "purchase_order",
    targetId: order._id.toString(),
    summary: `Returned ${unitsReturned} unit${unitsReturned === 1 ? "" : "s"} on ${order.reference} to ${order.supplierSnapshot.name}`,
    metadata: {
      status: order.status,
      lines: planned.length,
      units: unitsReturned,
    },
  });

  return {
    success: true,
    purchaseOrder: await serializeDetail(order),
    unitsReturned,
  };
};

/**
 * Restock hints per product and location: locations that are out, at or
 * under their threshold, or likely to run out before a delivery arrives.
 * Suggested quantities come from recent sales velocity (when there is
 * enough history) and subtract units already on open purchase orders.
 */
export const listRestockSuggestionsService = async (
  tenantId: string,
  scope: StoreScope = null,
): Promise<{ success: true; suggestions: RestockSuggestion[] }> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const [stores, products, soldIndex, orders] = await Promise.all([
    storeModel
      .find({
        tenantId: tenantObjectId,
        archivedAt: { $exists: false },
        ...scopeStoreFilter(scope),
      })
      .select("_id store.location lowStockThreshold leadTimeDays")
      .lean(),
    productModel
      .find({ tenantId: tenantObjectId, archivedAt: { $exists: false } })
      .select(
        "_id name sellingUnit stockByLocation reorderPoints createdAt costPriceKobo variants.costPriceKobo",
      )
      .lean(),
    getSoldIndex({ since: velocityWindowStart(), tenantId: tenantObjectId }),
    purchaseOrderModel
      .find({
        tenantId: tenantObjectId,
        status: { $in: ["ordered", "partially_received", "received"] },
        ...scopeStoreFilter(scope),
      })
      .sort({ createdAt: -1 })
      .select("status storeId items supplierId supplierSnapshot createdAt")
      .lean(),
  ]);

  const locations = new Map(
    stores.map((store) => [store._id.toString(), store]),
  );
  const thresholds = new Map(
    stores.map((store) => [
      store._id.toString(),
      store.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
    ]),
  );
  const leadTimes = new Map(
    stores.map((store) => [
      store._id.toString(),
      store.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS,
    ]),
  );

  const incoming = new Map<string, number>();
  const lastSupplier = new Map<
    string,
    { supplierId: string; name: string; unitCostKobo?: number }
  >();
  for (const order of orders) {
    const storeId = order.storeId.toString();
    const open =
      order.status === "ordered" || order.status === "partially_received";
    for (const item of order.items) {
      const productId = item.productId.toString();
      if (open) {
        const remaining = Math.max(
          0,
          item.quantity - item.receivedQuantity - (item.cancelledQuantity ?? 0),
        );
        if (remaining > 0) {
          const key = `${productId}:${storeId}`;
          incoming.set(key, (incoming.get(key) ?? 0) + remaining);
        }
      }
      if (!lastSupplier.has(productId)) {
        lastSupplier.set(productId, {
          supplierId: order.supplierId.toString(),
          name: order.supplierSnapshot?.name ?? "Supplier",
          unitCostKobo: item.unitCostKobo,
        });
      }
    }
  }

  const suggestions: RestockSuggestion[] = [];
  for (const product of products) {
    const productId = product._id.toString();
    const reorderPoints = new Map(
      (
        product as unknown as {
          reorderPoints?: Array<{ storeId: { toString(): string }; value: number }>;
        }
      ).reorderPoints?.map((point) => [point.storeId.toString(), point.value]) ??
        [],
    );
    const productThresholds = new Map([...thresholds, ...reorderPoints]);
    const previous = lastSupplier.get(productId);
    const firstVariant = (
      product as unknown as {
        variants?: Array<{ costPriceKobo?: number }>;
      }
    ).variants?.[0];
    const fallbackCost =
      product.costPriceKobo ?? firstVariant?.costPriceKobo ?? 0;

    for (const entry of estimateProductLocations({
      product,
      soldIndex,
      thresholds: productThresholds,
      leadTimes,
    })) {
      const store = locations.get(entry.storeId);
      if (!store) continue;
      const reason = describeRestockNeed(entry);
      if (!reason) continue;
      const incomingQuantity =
        incoming.get(`${productId}:${entry.storeId}`) ?? 0;
      const suggestedQuantity = planRestockQuantity({
        quantity: entry.quantity,
        threshold: entry.threshold,
        leadTimeDays: entry.leadTimeDays,
        estimate: entry.estimate,
        incomingQuantity,
      });
      if (suggestedQuantity < 1) continue;

      suggestions.push({
        productId,
        productName: product.name,
        sellingUnit: product.sellingUnit ?? "unit",
        storeId: entry.storeId,
        location: store.store?.location ?? "Location",
        quantity: entry.quantity,
        threshold: entry.threshold,
        leadTimeDays: entry.leadTimeDays,
        daysOfStockLeft: entry.estimate.daysOfStockLeft,
        perDay: entry.estimate.perDay,
        basis: entry.estimate.basis,
        reason,
        incomingQuantity,
        suggestedQuantity,
        unitCostKobo: previous?.unitCostKobo ?? fallbackCost,
        ...(previous && {
          lastSupplier: {
            supplierId: previous.supplierId,
            name: previous.name,
          },
        }),
      });
    }
  }

  suggestions.sort(
    (a, b) =>
      restockUrgencyRank(a.reason) - restockUrgencyRank(b.reason) ||
      (a.daysOfStockLeft ?? Number.POSITIVE_INFINITY) -
        (b.daysOfStockLeft ?? Number.POSITIVE_INFINITY) ||
      b.suggestedQuantity - a.suggestedQuantity,
  );

  return {
    success: true,
    suggestions: suggestions.slice(0, RESTOCK_SUGGESTION_LIMIT),
  };
};
