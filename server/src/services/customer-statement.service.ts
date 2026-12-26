import { Types } from "mongoose";
import authUserModel from "../models/auth-user.model.js";
import customerModel from "../models/customer.model.js";
import invoiceModel from "../models/invoice.model.js";
import storeModel from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import type {
  PublicStatementBill,
  PublicStatementData,
} from "../libs/customer-statement.js";
import { statementTokenMatches } from "../libs/customer-statement-token.js";
import { createInvoiceToken } from "../libs/invoice-token.js";
import { isTenantSuspended } from "./account-access.service.js";

/** Drafts are not issued yet and voided bills are cancelled: neither is owed. */
const STATEMENT_BILL_STATUSES = [
  "sent",
  "partial",
  "paid",
  "carried",
] as const;
export const STATEMENT_BILL_LIMIT = 100;

/**
 * Loads the public customer statement only when the customer is active and the
 * capability token matches the customer's current token version.
 */
export const getPublicStatementService = async (
  customerId: string,
  token: string,
): Promise<PublicStatementData | null> => {
  if (!Types.ObjectId.isValid(customerId)) return null;

  const customer = await customerModel
    .findOne({ _id: new Types.ObjectId(customerId), isActive: true })
    .select("name tenantId creditBalanceKobo statementTokenVersion")
    .lean();
  if (!customer) return null;
  if (
    !statementTokenMatches(
      customerId,
      customer.statementTokenVersion ?? 0,
      token,
    )
  ) {
    return null;
  }
  if (await isTenantSuspended(customer.tenantId)) return null;

  const match = {
    tenantId: customer.tenantId,
    customerId: customer._id,
    status: { $in: STATEMENT_BILL_STATUSES },
  };

  const [summaryRows, billRows] = await Promise.all([
    invoiceModel.aggregate<{
      totalBills: number;
      billedKobo: number;
      paidKobo: number;
      outstandingKobo: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: null,
          totalBills: { $sum: 1 },
          // A carried previous balance is the same sale shown on an older bill;
          // counting it again here would bill the customer twice.
          billedKobo: {
            $sum: {
              $subtract: [
                "$totalKobo",
                { $ifNull: ["$carriedBalanceKobo", 0] },
              ],
            },
          },
          paidKobo: { $sum: "$amountPaidKobo" },
          outstandingKobo: {
            $sum: {
              $cond: [
                { $in: ["$status", ["sent", "partial"]] },
                "$balanceKobo",
                0,
              ],
            },
          },
        },
      },
    ]),
    invoiceModel
      .find(match)
      .select(
        "number status storeId totalKobo carriedBalanceKobo carriedOutKobo amountPaidKobo balanceKobo dueDate createdAt tokenVersion",
      )
      .sort({ createdAt: -1 })
      .limit(STATEMENT_BILL_LIMIT)
      .lean(),
  ]);

  const summary = summaryRows[0] ?? {
    totalBills: 0,
    billedKobo: 0,
    paidKobo: 0,
    outstandingKobo: 0,
  };

  // Brand with the store of the latest bill, else the tenant's default store.
  const storeId = billRows[0]?.storeId;
  const store =
    (storeId
      ? await storeModel
          .findOne({ _id: storeId, tenantId: customer.tenantId })
          .select("businessName store.location address logo")
          .lean()
      : null) ??
    (await storeModel
      .findOne({ tenantId: customer.tenantId })
      .sort({ isDefault: -1, createdAt: 1 })
      .select("businessName store.location address logo")
      .lean());

  const tenant = await tenantModel
    .findById(customer.tenantId)
    .select("owner")
    .lean();
  const owner = tenant?.owner
    ? await authUserModel
        .findById(tenant.owner)
        .select("phone")
        .lean()
    : null;

  const bills: PublicStatementBill[] = billRows.map((bill) => ({
    number: bill.number,
    status: bill.status,
    totalKobo: bill.totalKobo,
    carriedBalanceKobo: bill.carriedBalanceKobo ?? 0,
    carriedOutKobo: bill.carriedOutKobo ?? 0,
    amountPaidKobo: bill.amountPaidKobo,
    balanceKobo: bill.balanceKobo,
    dueDate: bill.dueDate ?? null,
    createdAt: bill.createdAt,
    payToken:
      bill.status === "sent" || bill.status === "partial"
        ? createInvoiceToken(bill._id.toString(), bill.tokenVersion ?? 0)
        : null,
  }));

  return {
    customerName: customer.name,
    business: {
      name: store?.businessName ?? "Ownashop business",
      location: store?.store.location ?? "",
      address: store?.address ?? "",
      phone: owner?.phone ?? null,
      logoUrl: store?.logo?.url ?? null,
    },
    creditBalanceKobo: customer.creditBalanceKobo ?? 0,
    asOf: new Date(),
    summary: {
      totalBills: summary.totalBills,
      listedBills: bills.length,
      billedKobo: summary.billedKobo,
      paidKobo: summary.paidKobo,
      outstandingKobo: summary.outstandingKobo,
    },
    bills,
  };
};
