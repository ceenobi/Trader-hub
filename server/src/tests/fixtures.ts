import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import authUserModel from "../models/auth-user.model.js";
import customerModel from "../models/customer.model.js";
import invoiceModel from "../models/invoice.model.js";
import tenantModel from "../models/tenant.model.js";

let sequence = 0;

/** Minimal user row (Better Auth owns the collection; raw insert skips it). */
export const makeUser = async ({
  email,
  name = "Test Owner",
}: {
  email?: string;
  name?: string;
} = {}): Promise<{ _id: Types.ObjectId; email: string }> => {
  const _id = new Types.ObjectId();
  const resolvedEmail = email ?? `owner-${_id.toString()}@example.com`;
  const now = new Date();
  await authUserModel.collection.insertOne({
    _id,
    name,
    email: resolvedEmail,
    emailVerified: true,
    role: "user",
    isOnboarded: false,
    createdAt: now,
    updatedAt: now,
  });
  return { _id, email: resolvedEmail };
};

export const makeTenant = async ({
  owner,
  name = "Test Shop",
}: {
  owner: Types.ObjectId;
  name?: string;
}) => tenantModel.create({ name, owner });

export const makeCustomer = async ({
  tenantId,
  createdBy,
  name = "Test Customer",
}: {
  tenantId: Types.ObjectId;
  createdBy: Types.ObjectId;
  name?: string;
}) =>
  customerModel.create({
    tenantId,
    name,
    phone: "+2348000000000",
    createdBy,
  });

export const makeInvoice = async ({
  tenantId,
  customerId,
  storeId,
  createdBy,
  totalKobo,
  amountPaidKobo = 0,
  status,
  email,
}: {
  tenantId: Types.ObjectId;
  customerId?: Types.ObjectId;
  storeId: Types.ObjectId;
  createdBy: Types.ObjectId;
  totalKobo: number;
  amountPaidKobo?: number;
  status?: "draft" | "sent" | "partial" | "paid" | "void";
  email?: string;
}) => {
  const balanceKobo = Math.max(0, totalKobo - amountPaidKobo);
  const resolvedStatus =
    status ??
    (balanceKobo === 0 ? "paid" : amountPaidKobo > 0 ? "partial" : "sent");
  sequence += 1;
  return invoiceModel.create({
    tenantId,
    ...(customerId && { customerId }),
    storeId,
    number: `INV-T${sequence}-${randomUUID().slice(0, 6)}`,
    tokenHash: randomUUID(),
    createdBy,
    customerSnapshot: {
      name: "Test Customer",
      phone: "+2348000000000",
      ...(email && { email }),
    },
    items: [
      {
        productId: new Types.ObjectId(),
        name: "Test item",
        quantity: 1,
        catalogueUnitPriceKobo: totalKobo,
        unitPriceKobo: totalKobo,
        lineTotalKobo: totalKobo,
      },
    ],
    subtotalKobo: totalKobo,
    totalKobo,
    amountPaidKobo,
    balanceKobo,
    status: resolvedStatus,
    ...(resolvedStatus === "sent" ? { sentAt: new Date() } : {}),
  });
};
