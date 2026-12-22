import { Types } from "mongoose";
import type { z } from "zod";
import {
  canApplyTransferAction,
  formatTransferReference,
  reconcileTransferReceipt,
} from "../libs/stock-transfer.js";
import type {
  cancelTransferSchema,
  createTransferSchema,
  dispatchTransferSchema,
  receiveTransferSchema,
} from "../libs/validations.js";
import productModel from "../models/product.model.js";
import storeModel from "../models/store.model.js";
import stockTransferModel, {
  type IStockTransfer,
  type IStockTransferEvent,
} from "../models/stock-transfer.model.js";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";
import type {
  ProductStockCondition,
  StockTransferCarrier,
  StockTransferEventType,
  StockTransferStatus,
} from "../types/product.js";
import { logLocationActivity } from "./location-activity.service.js";
import { bumpListGeneration } from "../libs/cache.js";
import { createNotification } from "./notification-feed.service.js";
import { velocityWindowStart, planRebalance } from "../libs/sales-velocity.js";
import { estimateProductLocations, getSoldIndex } from "./sales-velocity.service.js";
import { findStockBinLocation } from "../libs/pick-list.js";
import {
  applyStockDelta,
  refreshProductSummary,
} from "../libs/stock-levels.js";
import {
  DEFAULT_LEAD_TIME_DAYS,
  DEFAULT_LOW_STOCK_THRESHOLD,
} from "../types/store.js";
import {
  isStoreInScope,
  storeAccessDenied,
  type StoreScope,
} from "../libs/store-scope.js";

type CreateTransferInput = z.infer<typeof createTransferSchema>;
type DispatchTransferInput = z.infer<typeof dispatchTransferSchema>;
type ReceiveTransferInput = z.infer<typeof receiveTransferSchema>;
type CancelTransferInput = z.infer<typeof cancelTransferSchema>;

export type TransferResult =
  | { success: true; transfer: IStockTransfer }
  | { success: false; status: number; message: string };

export type TransferListItem = {
  _id: string;
  reference: string;
  productId: string;
  variantKey?: string;
  fromStoreId: string;
  toStoreId: string;
  quantity: number;
  condition: ProductStockCondition;
  status: StockTransferStatus;
  expectedArrivalAt?: Date;
  sentAt?: Date;
  receivedAt?: Date;
  receivedQuantity?: number;
  damagedQuantity?: number;
  shortfallQuantity?: number;
  createdAt: Date;
};

export type TransferDetailEvent = {
  type: StockTransferEventType;
  at: Date;
  byName: string;
  note?: string;
};

export type TransferDetail = {
  _id: string;
  reference: string;
  productId: string;
  productName: string;
  variantKey?: string;
  sellingUnit: string;
  fromStore: { _id: string; location: string; shop: string };
  toStore: { _id: string; location: string; shop: string };
  /** Shelf/bin code where the stock sits at the source location. */
  fromBinLocation?: string;
  quantity: number;
  condition: ProductStockCondition;
  status: StockTransferStatus;
  createdAt: Date;
  sentAt?: Date;
  expectedArrivalAt?: Date;
  carrier?: StockTransferCarrier;
  courierName?: string;
  courierPhone?: string;
  trackingNumber?: string;
  receivedAt?: Date;
  receivedByName?: string;
  receivedQuantity?: number;
  damagedQuantity?: number;
  shortfallQuantity?: number;
  receiveNote?: string;
  cancelledAt?: Date;
  cancelReason?: string;
  events: TransferDetailEvent[];
};

export type TransferDetailResult =
  | { success: true; transfer: TransferDetail }
  | { success: false; status: number; message: string };

const nextTransferReference = async (tenantId: Types.ObjectId) => {
  const tenant = await tenantModel
    .findOneAndUpdate(
      { _id: tenantId },
      { $inc: { transferSequence: 1 } },
      { returnDocument: "after" },
    )
    .select("transferSequence")
    .lean();
  return formatTransferReference(tenant?.transferSequence ?? 1);
};

export const createTransferService = async (
  tenantId: string,
  requestedBy: string,
  input: CreateTransferInput,
  scope: StoreScope = null,
): Promise<TransferResult> => {
  if (
    !isStoreInScope(scope, input.fromStoreId) ||
    !isStoreInScope(scope, input.toStoreId)
  ) {
    return storeAccessDenied();
  }
  const tenantObjectId = new Types.ObjectId(tenantId);
  const productObjectId = new Types.ObjectId(input.productId);
  const fromStoreId = new Types.ObjectId(input.fromStoreId);
  const toStoreId = new Types.ObjectId(input.toStoreId);

  const product = (await productModel
    .findOne({
      _id: productObjectId,
      tenantId: tenantObjectId,
      archivedAt: { $exists: false },
    })
    .select("name variants")
    .lean()) as unknown as {
    name: string;
    variants?: Array<{ key: string }>;
  } | null;
  if (!product) {
    return { success: false, status: 404, message: "Product not found." };
  }

  const stores = await storeModel
    .find({
      _id: { $in: [fromStoreId, toStoreId] },
      tenantId: tenantObjectId,
      archivedAt: { $exists: false },
    })
    .select("_id store.location")
    .lean();
  if (stores.length !== 2) {
    return {
      success: false,
      status: 400,
      message: "Both locations must belong to your business.",
    };
  }

  if (
    input.variantKey &&
    !(product.variants ?? []).some(
      (variant) => variant.key === input.variantKey,
    )
  ) {
    return { success: false, status: 400, message: "Variant not found." };
  }

  const reference = await nextTransferReference(tenantObjectId);
  const requestedAt = new Date();
  const transfer = await stockTransferModel.create({
    tenantId: tenantObjectId,
    reference,
    productId: productObjectId,
    ...(input.variantKey && { variantKey: input.variantKey }),
    fromStoreId,
    toStoreId,
    quantity: input.quantity,
    condition: input.condition,
    requestedBy: new Types.ObjectId(requestedBy),
    events: [
      { type: "requested", at: requestedAt, byUserId: new Types.ObjectId(requestedBy) },
    ],
  });

  return { success: true, transfer };
};

export const listTransfersService = async (
  tenantId: string,
  scope: StoreScope = null,
): Promise<TransferListItem[]> => {
  const scopedIds =
    scope === null
      ? null
      : scope
          .filter((id) => Types.ObjectId.isValid(id))
          .map((id) => new Types.ObjectId(id));
  const transfers = await stockTransferModel
    .find({
      tenantId: new Types.ObjectId(tenantId),
      ...(scopedIds !== null && {
        $or: [{ fromStoreId: { $in: scopedIds } }, { toStoreId: { $in: scopedIds } }],
      }),
    })
    .sort({ createdAt: -1 })
    .lean();

  return transfers.map((transfer) => ({
    _id: transfer._id.toString(),
    reference: transfer.reference,
    productId: transfer.productId.toString(),
    ...(transfer.variantKey && { variantKey: transfer.variantKey }),
    fromStoreId: transfer.fromStoreId.toString(),
    toStoreId: transfer.toStoreId.toString(),
    quantity: transfer.quantity,
    condition: transfer.condition,
    status: transfer.status,
    ...(transfer.expectedArrivalAt && {
      expectedArrivalAt: transfer.expectedArrivalAt,
    }),
    ...(transfer.sentAt && { sentAt: transfer.sentAt }),
    ...(transfer.receivedAt && { receivedAt: transfer.receivedAt }),
    ...(transfer.receivedQuantity !== undefined && {
      receivedQuantity: transfer.receivedQuantity,
    }),
    ...(transfer.damagedQuantity !== undefined && {
      damagedQuantity: transfer.damagedQuantity,
    }),
    ...(transfer.shortfallQuantity !== undefined && {
      shortfallQuantity: transfer.shortfallQuantity,
    }),
    createdAt: transfer.createdAt,
  }));
};

export const getTransferService = async (
  tenantId: string,
  transferId: string,
  scope: StoreScope = null,
): Promise<TransferDetailResult> => {
  const transfer = await stockTransferModel.findOne({
    _id: new Types.ObjectId(transferId),
    tenantId: new Types.ObjectId(tenantId),
  });
  if (
    !transfer ||
    (scope !== null &&
      !isStoreInScope(scope, transfer.fromStoreId.toString()) &&
      !isStoreInScope(scope, transfer.toStoreId.toString()))
  ) {
    return { success: false, status: 404, message: "Transfer not found." };
  }

  const [product, stores, actors, receiver] = await Promise.all([
    productModel
      .findById(transfer.productId)
      .select("name sellingUnit stockByLocation variants")
      .lean(),
    storeModel
      .find({ _id: { $in: [transfer.fromStoreId, transfer.toStoreId] } })
      .select("_id store.location store.shop")
      .lean(),
    authUserModel
      .find({
        _id: {
          $in: transfer.events.map(
            (event: IStockTransferEvent) => event.byUserId,
          ),
        },
      })
      .select("name")
      .lean(),
    transfer.receivedBy
      ? authUserModel.findById(transfer.receivedBy).select("name").lean()
      : null,
  ]);

  const store = (id: Types.ObjectId) => {
    const match = stores.find((item) => item._id.equals(id));
    return {
      _id: id.toString(),
      location: match?.store.location ?? "Unknown location",
      shop: match?.store.shop ?? "shop",
    };
  };
  const actorName = (id: Types.ObjectId) =>
    actors.find((actor) => actor._id.equals(id))?.name ?? "A team member";
  const fromBinLocation = product
    ? findStockBinLocation(
        product,
        transfer.fromStoreId.toString(),
        transfer.variantKey,
      )
    : undefined;

  return {
    success: true,
    transfer: {
      _id: transfer._id.toString(),
      reference: transfer.reference,
      productId: transfer.productId.toString(),
      productName: product?.name ?? "Product",
      ...(transfer.variantKey && { variantKey: transfer.variantKey }),
      sellingUnit: product?.sellingUnit ?? "piece",
      fromStore: store(transfer.fromStoreId),
      toStore: store(transfer.toStoreId),
      ...(fromBinLocation && { fromBinLocation }),
      quantity: transfer.quantity,
      condition: transfer.condition,
      status: transfer.status,
      createdAt: transfer.createdAt,
      ...(transfer.sentAt && { sentAt: transfer.sentAt }),
      ...(transfer.expectedArrivalAt && {
        expectedArrivalAt: transfer.expectedArrivalAt,
      }),
      ...(transfer.carrier && { carrier: transfer.carrier }),
      ...(transfer.courierName && { courierName: transfer.courierName }),
      ...(transfer.courierPhone && { courierPhone: transfer.courierPhone }),
      ...(transfer.trackingNumber && {
        trackingNumber: transfer.trackingNumber,
      }),
      ...(transfer.receivedAt && { receivedAt: transfer.receivedAt }),
      ...(receiver?.name && { receivedByName: receiver.name }),
      ...(transfer.receivedQuantity !== undefined && {
        receivedQuantity: transfer.receivedQuantity,
      }),
      ...(transfer.damagedQuantity !== undefined && {
        damagedQuantity: transfer.damagedQuantity,
      }),
      ...(transfer.shortfallQuantity !== undefined && {
        shortfallQuantity: transfer.shortfallQuantity,
      }),
      ...(transfer.receiveNote && { receiveNote: transfer.receiveNote }),
      ...(transfer.cancelledAt && { cancelledAt: transfer.cancelledAt }),
      ...(transfer.cancelReason && { cancelReason: transfer.cancelReason }),
      events: transfer.events.map((event: IStockTransferEvent) => ({
        type: event.type,
        at: event.at,
        byName: actorName(event.byUserId),
        ...(event.note && { note: event.note }),
      })),
    },
  };
};

type TransferActionLookup =
  | { transfer: IStockTransfer; error: null }
  | {
      transfer: null;
      error: { success: false; status: number; message: string };
    };

const findTransferForAction = async (
  tenantId: string,
  transferId: string,
  action: "dispatch" | "receive" | "cancel",
  scope: StoreScope = null,
): Promise<TransferActionLookup> => {
  const transfer = await stockTransferModel.findOne({
    _id: new Types.ObjectId(transferId),
    tenantId: new Types.ObjectId(tenantId),
  });
  if (
    !transfer ||
    (scope !== null &&
      !isStoreInScope(scope, transfer.fromStoreId.toString()) &&
      !isStoreInScope(scope, transfer.toStoreId.toString()))
  ) {
    return {
      transfer: null,
      error: { success: false as const, status: 404, message: "Transfer not found." },
    };
  }
  if (
    scope !== null &&
    (action === "receive"
      ? !isStoreInScope(scope, transfer.toStoreId.toString())
      : !isStoreInScope(scope, transfer.fromStoreId.toString()))
  ) {
    return {
      transfer: null,
      error: { ...storeAccessDenied(), success: false as const },
    };
  }
  if (!canApplyTransferAction(transfer.status, action)) {
    return {
      transfer: null,
      error: {
        success: false as const,
        status: 409,
        message:
          action === "receive"
            ? "Only transfers on the way can be received."
            : action === "cancel"
              ? "Only requested transfers can be cancelled."
              : "Only requested transfers can be dispatched.",
      },
    };
  }
  return { transfer, error: null };
};

export const dispatchTransferService = async (
  tenantId: string,
  transferId: string,
  actorId: string,
  input: DispatchTransferInput,
  scope: StoreScope = null,
): Promise<TransferResult> => {
  const { transfer, error } = await findTransferForAction(
    tenantId,
    transferId,
    "dispatch",
    scope,
  );
  if (!transfer) return error;

  if (
    input.expectedArrivalAt &&
    input.expectedArrivalAt.getTime() <= Date.now()
  ) {
    return {
      success: false,
      status: 400,
      message: "Expected arrival must be in the future.",
    };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const updated = await applyStockDelta(
    tenantObjectId,
    transfer.productId,
    transfer.variantKey,
    transfer.fromStoreId,
    transfer.condition,
    -transfer.quantity,
  );
  if (!updated) {
    return {
      success: false,
      status: 400,
      message: "Not enough stock at the source location.",
    };
  }

  transfer.status = "in_transit";
  transfer.sentAt = new Date();
  if (input.expectedArrivalAt) {
    transfer.expectedArrivalAt = input.expectedArrivalAt;
  }
  if (input.carrier) transfer.carrier = input.carrier;
  if (input.courierName) transfer.courierName = input.courierName;
  if (input.courierPhone) transfer.courierPhone = input.courierPhone;
  if (input.trackingNumber) transfer.trackingNumber = input.trackingNumber;
  transfer.events.push({
    type: "dispatched",
    at: transfer.sentAt,
    byUserId: new Types.ObjectId(actorId),
    ...(input.note && { note: input.note }),
  });
  await transfer.save();
  await refreshProductSummary(tenantObjectId, transfer.productId);
  await bumpListGeneration("products");

  const [product, fromStore, toStore] = await Promise.all([
    productModel.findById(transfer.productId).select("name").lean(),
    storeModel.findById(transfer.fromStoreId).select("store.location").lean(),
    storeModel.findById(transfer.toStoreId).select("store.location").lean(),
  ]);
  await logLocationActivity({
    tenantId,
    storeId: transfer.fromStoreId.toString(),
    actorId,
    type: "transfer_out",
    message: `${transfer.quantity} × ${product?.name ?? "stock"} sent from ${fromStore?.store.location ?? "a location"} to ${toStore?.store.location ?? "another location"}`,
    metadata: {
      transferId: transfer._id.toString(),
      toStoreId: transfer.toStoreId.toString(),
    },
  });
  await createNotification({
    tenantId,
    storeId: transfer.fromStoreId.toString(),
    type: "transfer_dispatched",
    title: `${transfer.quantity} × ${product?.name ?? "stock"} on the way`,
    message: `${fromStore?.store.location ?? "A location"} → ${toStore?.store.location ?? "another location"}`,
    href: `/dashboard/transfers/${transfer._id.toString()}`,
    dedupeKey: `transfer_dispatched:${transfer._id.toString()}`,
  });

  return { success: true, transfer };
};

export const receiveTransferService = async (
  tenantId: string,
  transferId: string,
  actorId: string,
  input: ReceiveTransferInput,
  scope: StoreScope = null,
): Promise<TransferResult> => {
  const { transfer, error } = await findTransferForAction(
    tenantId,
    transferId,
    "receive",
    scope,
  );
  if (!transfer) return error;

  const receipt = reconcileTransferReceipt({
    sentQuantity: transfer.quantity,
    receivedQuantity: input.receivedQuantity,
    damagedQuantity: input.damagedQuantity,
  });
  if (!receipt.success) {
    return { success: false, status: 400, message: receipt.message };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  if (receipt.receivedQuantity > 0) {
    const credited = await applyStockDelta(
      tenantObjectId,
      transfer.productId,
      transfer.variantKey,
      transfer.toStoreId,
      "new",
      receipt.receivedQuantity,
    );
    if (!credited) {
      return {
        success: false,
        status: 400,
        message: "Destination stock row was not found.",
      };
    }
  }
  if (receipt.damagedQuantity > 0) {
    const credited = await applyStockDelta(
      tenantObjectId,
      transfer.productId,
      transfer.variantKey,
      transfer.toStoreId,
      "damaged",
      receipt.damagedQuantity,
    );
    if (!credited) {
      return {
        success: false,
        status: 400,
        message: "Destination damaged stock row was not found.",
      };
    }
  }

  transfer.status = "received";
  transfer.receivedBy = new Types.ObjectId(actorId);
  transfer.receivedAt = new Date();
  transfer.receivedQuantity = receipt.receivedQuantity;
  transfer.damagedQuantity = receipt.damagedQuantity;
  transfer.shortfallQuantity = receipt.shortfallQuantity;
  if (input.note) transfer.receiveNote = input.note;
  transfer.events.push({
    type: "received",
    at: transfer.receivedAt,
    byUserId: new Types.ObjectId(actorId),
    note:
      input.note ??
      `${receipt.receivedQuantity} arrived${
        receipt.damagedQuantity > 0
          ? `, ${receipt.damagedQuantity} damaged`
          : ""
      }${receipt.shortfallQuantity > 0 ? `, ${receipt.shortfallQuantity} missing` : ""}`,
  });
  await transfer.save();
  await refreshProductSummary(tenantObjectId, transfer.productId);
  await bumpListGeneration("products");

  if (receipt.receivedQuantity > 0) {
    const [product, fromStore] = await Promise.all([
      productModel.findById(transfer.productId).select("name").lean(),
      storeModel
        .findById(transfer.fromStoreId)
        .select("store.location")
        .lean(),
    ]);
    await logLocationActivity({
      tenantId,
      storeId: transfer.toStoreId.toString(),
      actorId,
      type: "transfer_in",
      message: `${receipt.receivedQuantity} × ${product?.name ?? "stock"} received from ${fromStore?.store.location ?? "another location"}`,
      metadata: {
        transferId: transfer._id.toString(),
        fromStoreId: transfer.fromStoreId.toString(),
      },
    });
    await createNotification({
      tenantId,
      storeId: transfer.toStoreId.toString(),
      type: "transfer_received",
      title: `${receipt.receivedQuantity} × ${product?.name ?? "stock"} received`,
      message: [
        `from ${fromStore?.store.location ?? "another location"}`,
        receipt.damagedQuantity > 0 && `${receipt.damagedQuantity} damaged`,
        receipt.shortfallQuantity > 0 && `${receipt.shortfallQuantity} missing`,
      ]
        .filter(Boolean)
        .join(" · "),
      href: `/dashboard/transfers/${transfer._id.toString()}`,
      dedupeKey: `transfer_received:${transfer._id.toString()}`,
    });
  }

  return { success: true, transfer };
};

export const cancelTransferService = async (
  tenantId: string,
  transferId: string,
  actorId: string,
  input: CancelTransferInput,
  scope: StoreScope = null,
): Promise<TransferResult> => {
  const { transfer, error } = await findTransferForAction(
    tenantId,
    transferId,
    "cancel",
    scope,
  );
  if (!transfer) return error;

  transfer.status = "cancelled";
  transfer.cancelledAt = new Date();
  transfer.cancelledBy = new Types.ObjectId(actorId);
  if (input.reason) transfer.cancelReason = input.reason;
  transfer.events.push({
    type: "cancelled",
    at: transfer.cancelledAt,
    byUserId: new Types.ObjectId(actorId),
    ...(input.reason && { note: input.reason }),
  });
  await transfer.save();
  await createNotification({
    tenantId,
    storeId: transfer.fromStoreId.toString(),
    type: "transfer_cancelled",
    title: "Transfer cancelled",
    message: `${transfer.reference}${input.reason ? ` · ${input.reason}` : ""}`,
    href: `/dashboard/transfers/${transfer._id.toString()}`,
    dedupeKey: `transfer_cancelled:${transfer._id.toString()}`,
  });

  return { success: true, transfer };
};

export type TransferSuggestion = {
  productId: string;
  productName: string;
  sellingUnit: string;
  from: {
    storeId: string;
    location: string;
    quantity: number;
    surplus: number;
  };
  to: {
    storeId: string;
    location: string;
    quantity: number;
    daysOfStockLeft: number;
    leadTimeDays: number;
    perDay: number;
  };
  suggestedQuantity: number;
};

const SUGGESTION_LIMIT = 6;

/**
 * Cross-location rebalance hints: a location that will run out inside its
 * lead time, paired with the location holding the most spare stock of the
 * same product. Read-only; the owner still reviews each move.
 */
export const listTransferSuggestionsService = async (
  tenantId: string,
  scope: StoreScope = null,
): Promise<{ success: true; suggestions: TransferSuggestion[] }> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const scopedIds =
    scope === null
      ? null
      : scope
          .filter((id) => Types.ObjectId.isValid(id))
          .map((id) => new Types.ObjectId(id));
  const [stores, products, soldIndex] = await Promise.all([
    storeModel
      .find({
        tenantId: tenantObjectId,
        archivedAt: { $exists: false },
        ...(scopedIds !== null && { _id: { $in: scopedIds } }),
      })
      .select("_id store.location lowStockThreshold leadTimeDays")
      .lean(),
    productModel
      .find({ tenantId: tenantObjectId, archivedAt: { $exists: false } })
      .select(
        "_id name sellingUnit stockByLocation reorderPoints createdAt",
      )
      .lean(),
    getSoldIndex({ since: velocityWindowStart(), tenantId: tenantObjectId }),
  ]);

  const locations = new Map(stores.map((store) => [store._id.toString(), store]));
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

  const suggestions: TransferSuggestion[] = [];
  for (const product of products) {
    const reorderPoints = new Map(
      (
        product as unknown as {
          reorderPoints?: Array<{ storeId: { toString(): string }; value: number }>;
        }
      ).reorderPoints?.map((point) => [point.storeId.toString(), point.value]) ??
        [],
    );
    const estimates = estimateProductLocations({
      product,
      soldIndex,
      thresholds: new Map([...thresholds, ...reorderPoints]),
      leadTimes,
    }).filter((entry) => locations.has(entry.storeId));

    for (const move of planRebalance(estimates)) {
      const destinationStore = locations.get(move.to.storeId);
      const sourceStore = locations.get(move.from.storeId);
      if (!destinationStore || !sourceStore) continue;

      suggestions.push({
        productId: product._id.toString(),
        productName: product.name,
        sellingUnit: product.sellingUnit,
        from: {
          storeId: move.from.storeId,
          location: sourceStore.store.location,
          quantity: move.from.quantity,
          surplus: move.from.quantity - move.from.threshold,
        },
        to: {
          storeId: move.to.storeId,
          location: destinationStore.store.location,
          quantity: move.to.quantity,
          daysOfStockLeft: move.to.estimate.daysOfStockLeft ?? 0,
          leadTimeDays: move.to.leadTimeDays,
          perDay: move.to.estimate.perDay,
        },
        suggestedQuantity: move.quantity,
      });
    }
  }

  suggestions.sort(
    (a, b) =>
      a.to.daysOfStockLeft - b.to.daysOfStockLeft ||
      b.suggestedQuantity - a.suggestedQuantity,
  );

  return { success: true, suggestions: suggestions.slice(0, SUGGESTION_LIMIT) };
};
