import { Types } from "mongoose";
import type { z } from "zod";
import type {
  createSupplierSchema,
  updateSupplierSchema,
} from "../libs/validations.js";
import purchaseOrderModel from "../models/purchase-order.model.js";
import supplierModel, { type ISupplier } from "../models/supplier.model.js";
import { OPEN_PURCHASE_ORDER_STATUSES } from "../types/purchase-order.js";
import { recordAudit } from "./audit.service.js";
import {
  scopeStoreFilter,
  type StoreScope,
} from "../libs/store-scope.js";

type CreateSupplierInput = z.infer<typeof createSupplierSchema>;
type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;

type ServiceError = { success: false; status: number; message: string };

export type SupplierSummary = {
  _id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  notes?: string;
  isActive: boolean;
  openOrderCount: number;
  lastOrderAt?: Date;
  createdAt: Date;
};

export type SupplierOrderHint = {
  _id: string;
  reference: string;
  status: string;
  subtotalKobo: number;
  createdAt: Date;
  expectedAt?: Date;
};

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const serializeSupplier = (supplier: ISupplier): SupplierSummary => ({
  _id: supplier._id.toString(),
  name: supplier.name,
  phone: supplier.phone,
  ...(supplier.email && { email: supplier.email }),
  ...(supplier.address && { address: supplier.address }),
  ...(supplier.notes && { notes: supplier.notes }),
  isActive: supplier.isActive,
  openOrderCount: 0,
  createdAt: supplier.createdAt,
});

export const listSuppliersService = async (
  tenantId: string,
  query: {
    search?: string;
    status: "all" | "active" | "inactive";
    page: number;
    limit: number;
  },
  scope: StoreScope = null,
) => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const filter: Record<string, unknown> = { tenantId: tenantObjectId };
  if (query.status === "active") filter.isActive = true;
  if (query.status === "inactive") filter.isActive = false;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [
      { name: pattern },
      { phone: pattern },
      { email: pattern },
    ];
  }

  const [suppliers, total] = await Promise.all([
    supplierModel
      .find(filter)
      .sort({ isActive: -1, name: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    supplierModel.countDocuments(filter),
  ]);

  const ids = suppliers.map((supplier) => supplier._id);
  const openCounts =
    ids.length > 0
      ? await purchaseOrderModel.aggregate<{ _id: Types.ObjectId; count: number }>(
          [
            {
              $match: {
                tenantId: tenantObjectId,
                supplierId: { $in: ids },
                status: { $in: OPEN_PURCHASE_ORDER_STATUSES },
                ...scopeStoreFilter(scope),
              },
            },
            { $group: { _id: "$supplierId", count: { $sum: 1 } } },
          ],
        )
      : [];
  const lastOrders =
    ids.length > 0
      ? await purchaseOrderModel.aggregate<{
          _id: Types.ObjectId;
          lastOrderAt: Date;
        }>([
          {
            $match: {
              tenantId: tenantObjectId,
              supplierId: { $in: ids },
              ...scopeStoreFilter(scope),
            },
          },
          { $group: { _id: "$supplierId", lastOrderAt: { $max: "$createdAt" } } },
        ])
      : [];
  const openById = new Map(
    openCounts.map((row) => [row._id.toString(), row.count]),
  );
  const lastById = new Map(
    lastOrders.map((row) => [row._id.toString(), row.lastOrderAt]),
  );

  const totalPages = Math.max(1, Math.ceil(total / query.limit));
  return {
    suppliers: suppliers.map((supplier) => ({
      ...serializeSupplier(supplier as ISupplier),
      openOrderCount: openById.get(supplier._id.toString()) ?? 0,
      ...(lastById.has(supplier._id.toString()) && {
        lastOrderAt: lastById.get(supplier._id.toString()),
      }),
    })),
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

export const getSupplierService = async (
  tenantId: string,
  supplierId: string,
  scope: StoreScope = null,
): Promise<
  | {
      success: true;
      supplier: SupplierSummary;
      recentOrders: SupplierOrderHint[];
    }
  | ServiceError
> => {
  if (!Types.ObjectId.isValid(supplierId)) {
    return { success: false, status: 400, message: "Invalid supplier." };
  }
  const tenantObjectId = new Types.ObjectId(tenantId);
  const supplier = await supplierModel.findOne({
    _id: new Types.ObjectId(supplierId),
    tenantId: tenantObjectId,
  });
  if (!supplier) {
    return { success: false, status: 404, message: "Supplier not found." };
  }

  const [openOrderCount, orders] = await Promise.all([
    purchaseOrderModel.countDocuments({
      tenantId: tenantObjectId,
      supplierId: supplier._id,
      status: { $in: OPEN_PURCHASE_ORDER_STATUSES },
      ...scopeStoreFilter(scope),
    }),
    purchaseOrderModel
      .find({
        tenantId: tenantObjectId,
        supplierId: supplier._id,
        ...scopeStoreFilter(scope),
      })
      .sort({ createdAt: -1 })
      .limit(10)
      .select("reference status subtotalKobo createdAt expectedAt")
      .lean(),
  ]);

  return {
    success: true,
    supplier: {
      ...serializeSupplier(supplier),
      openOrderCount,
    },
    recentOrders: orders.map((order) => ({
      _id: order._id.toString(),
      reference: order.reference,
      status: order.status,
      subtotalKobo: order.subtotalKobo,
      createdAt: order.createdAt,
      ...(order.expectedAt && { expectedAt: order.expectedAt }),
    })),
  };
};

export const createSupplierService = async (
  tenantId: string,
  userId: string,
  input: CreateSupplierInput,
): Promise<{ success: true; supplier: SupplierSummary } | ServiceError> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const duplicate = await supplierModel.exists({
    tenantId: tenantObjectId,
    phone: input.phone,
    isActive: true,
  });
  if (duplicate) {
    return {
      success: false,
      status: 409,
      message: "A supplier with this phone number already exists.",
    };
  }

  const supplier = await supplierModel.create({
    ...input,
    tenantId: tenantObjectId,
    createdBy: new Types.ObjectId(userId),
  });

  await recordAudit({
    tenantId,
    actorId: userId,
    action: "supplier_created",
    targetType: "supplier",
    targetId: supplier._id.toString(),
    summary: `Added supplier ${supplier.name}`,
  });

  return { success: true, supplier: serializeSupplier(supplier) };
};

export const updateSupplierService = async (
  tenantId: string,
  userId: string,
  supplierId: string,
  input: UpdateSupplierInput,
): Promise<{ success: true; supplier: SupplierSummary } | ServiceError> => {
  if (!Types.ObjectId.isValid(supplierId)) {
    return { success: false, status: 400, message: "Invalid supplier." };
  }
  const tenantObjectId = new Types.ObjectId(tenantId);
  const supplier = await supplierModel.findOne({
    _id: new Types.ObjectId(supplierId),
    tenantId: tenantObjectId,
  });
  if (!supplier) {
    return { success: false, status: 404, message: "Supplier not found." };
  }

  if (input.phone && input.phone !== supplier.phone) {
    const duplicate = await supplierModel.exists({
      tenantId: tenantObjectId,
      phone: input.phone,
      isActive: true,
      _id: { $ne: supplier._id },
    });
    if (duplicate) {
      return {
        success: false,
        status: 409,
        message: "A supplier with this phone number already exists.",
      };
    }
  }

  const wasActive = supplier.isActive;
  supplier.set(input);
  await supplier.save();

  await recordAudit({
    tenantId,
    actorId: userId,
    action:
      wasActive && input.isActive === false
        ? "supplier_deactivated"
        : "supplier_updated",
    targetType: "supplier",
    targetId: supplier._id.toString(),
    summary:
      wasActive && input.isActive === false
        ? `Deactivated supplier ${supplier.name}`
        : `Updated supplier ${supplier.name}`,
  });

  return { success: true, supplier: serializeSupplier(supplier) };
};

/**
 * Suppliers are deactivated rather than deleted so purchase-order history
 * keeps a valid reference. Open orders must be closed first.
 */
export const deactivateSupplierService = async (
  tenantId: string,
  userId: string,
  supplierId: string,
): Promise<{ success: true; message: string } | ServiceError> => {
  if (!Types.ObjectId.isValid(supplierId)) {
    return { success: false, status: 400, message: "Invalid supplier." };
  }
  const tenantObjectId = new Types.ObjectId(tenantId);
  const supplier = await supplierModel.findOne({
    _id: new Types.ObjectId(supplierId),
    tenantId: tenantObjectId,
  });
  if (!supplier) {
    return { success: false, status: 404, message: "Supplier not found." };
  }
  if (!supplier.isActive) {
    return { success: true, message: "Supplier is already inactive." };
  }

  const openOrder = await purchaseOrderModel.exists({
    tenantId: tenantObjectId,
    supplierId: supplier._id,
    status: { $in: OPEN_PURCHASE_ORDER_STATUSES },
  });
  if (openOrder) {
    return {
      success: false,
      status: 409,
      message:
        "This supplier still has open purchase orders. Receive or cancel them first.",
    };
  }

  supplier.isActive = false;
  await supplier.save();

  await recordAudit({
    tenantId,
    actorId: userId,
    action: "supplier_deactivated",
    targetType: "supplier",
    targetId: supplier._id.toString(),
    summary: `Deactivated supplier ${supplier.name}`,
  });

  return { success: true, message: "Supplier deactivated." };
};
