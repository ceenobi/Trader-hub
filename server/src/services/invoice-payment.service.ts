import crypto from "node:crypto";
import { Types } from "mongoose";
import type { z } from "zod";
import logger from "../config/logger.js";
import {
  createInvoiceToken,
  invoicePayUrl,
  invoiceTokenHash,
} from "../libs/invoice-token.js";
import type { recordInvoicePaymentSchema } from "../libs/validations.js";
import invoiceModel, {
  type IInvoice,
  type InvoiceItem,
} from "../models/invoice.model.js";
import paymentModel from "../models/payment.model.js";
import storeModel from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import userModel from "../models/user.model.js";
import type { ProviderPaymentEvent } from "../types/subscription.js";
import { applyPaymentAllocation } from "./invoice.service.js";
import { EmailService } from "./email.service.js";
import { paystackProvider } from "./paystack.provider.js";

type ServiceError = { success: false; status: number; message: string };

const PAYABLE_STATUSES = ["sent", "partial"];

const isPayable = (status: string): boolean =>
  PAYABLE_STATUSES.includes(status);

const ownerEmailAndPhone = async (tenantId: Types.ObjectId) => {
  const tenant = await tenantModel.findById(tenantId).select("owner").lean();
  if (!tenant?.owner) return { email: undefined, phone: undefined };
  const owner = await userModel
    .findById(tenant.owner)
    .select("email phone")
    .lean();
  return { email: owner?.email, phone: owner?.phone };
};

/**
 * Emails a receipt after money lands. Best-effort: a customer without an
 * email or a queue failure must never undo a recorded payment.
 */
const sendReceiptEmail = async (
  invoice: IInvoice,
  amountKobo: number,
  paidAt: Date,
): Promise<void> => {
  const to = invoice.customerSnapshot.email;
  if (!to) return;

  try {
    const [store, fresh] = await Promise.all([
      storeModel
        .findById(invoice.storeId)
        .select("businessName")
        .lean(),
      invoiceModel.findById(invoice._id).select("balanceKobo").lean(),
    ]);
    const token = createInvoiceToken(
      invoice._id.toString(),
      invoice.tokenVersion,
    );
    await EmailService.sendReceiptEmail({
      to,
      businessName: store?.businessName ?? "OjaHub business",
      customerName: invoice.customerSnapshot.name,
      invoiceNumber: invoice.number,
      amountKobo,
      balanceKobo: fresh?.balanceKobo ?? invoice.balanceKobo,
      paidAt,
      payLink: invoicePayUrl(token),
    });
  } catch (error) {
    logger.error(
      { err: error, invoiceId: invoice._id.toString() },
      "Receipt email could not be queued",
    );
  }
};

export const recordInvoicePaymentService = async (
  tenantId: string,
  userId: string,
  invoiceId: string,
  input: z.infer<typeof recordInvoicePaymentSchema>,
): Promise<
  | {
      success: true;
      message: string;
      allocatedKobo: number;
      surplusKobo: number;
    }
  | ServiceError
> => {
  if (!Types.ObjectId.isValid(invoiceId)) {
    return { success: false, status: 400, message: "Invalid invoice." };
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const invoice = await invoiceModel.findOne({
    _id: new Types.ObjectId(invoiceId),
    tenantId: tenantObjectId,
  });
  if (!invoice) {
    return { success: false, status: 404, message: "Invoice not found." };
  }
  if (!isPayable(invoice.status)) {
    return {
      success: false,
      status: 409,
      message: "This invoice cannot receive a payment.",
    };
  }

  const reference = `${input.method === "cash" ? "CASH" : "MAN"}-${crypto.randomUUID()}`;
  const payment = await paymentModel.create({
    tenantId: tenantObjectId,
    invoiceId: invoice._id,
    ...(invoice.customerId && { customerId: invoice.customerId }),
    provider: input.method,
    reference,
    amountKobo: input.amountKobo,
    status: "pending",
    channel: input.method,
    recordedBy: new Types.ObjectId(userId),
    ...(input.note && { note: input.note }),
  });

  const allocation = await applyPaymentAllocation({
    tenantId: tenantObjectId,
    invoice,
    amountKobo: input.amountKobo,
    source: input.method,
  });

  const paidAt = new Date();
  payment.status = "succeeded";
  payment.paidAt = paidAt;
  await payment.save();
  await sendReceiptEmail(invoice, input.amountKobo, paidAt);

  return {
    success: true,
    message: "Payment recorded.",
    ...allocation,
  };
};

/**
 * Applies a provider payment to its invoice. The Payment reference is unique
 * and its status is checked first, so a repeated webhook is a no-op.
 */
export const processInvoicePaymentEvent = async (
  event: ProviderPaymentEvent,
): Promise<void> => {
  if (event.type !== "payment.succeeded") return;

  const payment = await paymentModel.findOne({
    reference: event.reference,
    provider: "paystack",
  });
  if (!payment) return;
  if (payment.status === "succeeded") return;

  if (event.amount !== payment.amountKobo || event.currency !== "NGN") {
    logger.error(
      {
        reference: event.reference,
        expected: payment.amountKobo,
        received: event.amount,
      },
      "Invoice payment amount did not match the checkout",
    );
    return;
  }

  const invoice = await invoiceModel.findById(payment.invoiceId);
  if (!invoice) {
    logger.error(
      { reference: event.reference },
      "Invoice payment had no invoice",
    );
    return;
  }

  await applyPaymentAllocation({
    tenantId: invoice.tenantId,
    invoice,
    amountKobo: event.amount,
    source: "paystack",
  });

  payment.status = "succeeded";
  payment.paidAt = event.paidAt;
  payment.channel = "paystack";
  await payment.save();
  await sendReceiptEmail(invoice, event.amount, event.paidAt);
};

export const getPublicInvoiceService = async (token: string) => {
  const invoice = await invoiceModel.findOne({
    tokenHash: invoiceTokenHash(token),
  });
  if (!invoice) return null;

  const store = await storeModel
    .findById(invoice.storeId)
    .select("businessName store.location address")
    .lean();
  const contact = await ownerEmailAndPhone(invoice.tenantId);
  const [hasPendingPayment, lastPayment] = await Promise.all([
    paymentModel.exists({
      invoiceId: invoice._id,
      status: "pending",
      // Abandoned checkouts must not keep the page saying "being confirmed".
      createdAt: { $gt: new Date(Date.now() - 30 * 60 * 1000) },
    }),
    paymentModel
      .findOne({ invoiceId: invoice._id, status: "succeeded" })
      .sort({ paidAt: -1, createdAt: -1 })
      .select("amountKobo paidAt reference provider")
      .lean(),
  ]);

  return {
    number: invoice.number,
    status: invoice.status,
    payable: isPayable(invoice.status) && invoice.balanceKobo > 0,
    business: {
      name: store?.businessName ?? "OjaHub business",
      location: store?.store.location ?? "",
      address: store?.address ?? "",
      phone: contact.phone ?? null,
    },
    customerName: invoice.customerSnapshot.name,
    items: invoice.items.map((item: InvoiceItem) => ({
      name: item.name,
      variantKey: item.variantKey ?? null,
      quantity: item.quantity,
      unitPriceKobo: item.unitPriceKobo,
      lineTotalKobo: item.lineTotalKobo,
    })),
    subtotalKobo: invoice.subtotalKobo,
    carriedBalanceKobo: invoice.carriedBalanceKobo,
    discountKobo: invoice.discountKobo,
    totalKobo: invoice.totalKobo,
    amountPaidKobo: invoice.amountPaidKobo,
    balanceKobo: invoice.balanceKobo,
    note: invoice.note ?? null,
    dueDate: invoice.dueDate ?? null,
    createdAt: invoice.createdAt,
    hasPendingPayment: Boolean(hasPendingPayment),
    lastPayment: lastPayment
      ? {
          amountKobo: lastPayment.amountKobo,
          paidAt: lastPayment.paidAt ?? null,
          reference: lastPayment.reference,
          provider: lastPayment.provider,
        }
      : null,
  };
};

export const initializeInvoicePaymentService = async (
  token: string,
  origin: string,
): Promise<{ success: true; authorizationUrl: string } | ServiceError> => {
  const invoice = await invoiceModel.findOne({
    tokenHash: invoiceTokenHash(token),
  });
  if (!invoice) {
    return { success: false, status: 404, message: "Invoice not found." };
  }
  if (!isPayable(invoice.status) || invoice.balanceKobo <= 0) {
    return {
      success: false,
      status: 409,
      message: "This invoice is not open for payment.",
    };
  }

  const reference = `INVPAY-${invoice._id.toString()}-${crypto.randomBytes(6).toString("hex")}`;
  const payment = await paymentModel.create({
    tenantId: invoice.tenantId,
    invoiceId: invoice._id,
    ...(invoice.customerId && { customerId: invoice.customerId }),
    provider: "paystack",
    reference,
    amountKobo: invoice.balanceKobo,
    status: "pending",
  });

  const contact = await ownerEmailAndPhone(invoice.tenantId);
  const email = invoice.customerSnapshot.email ?? contact.email;
  if (!email) {
    payment.status = "failed";
    await payment.save();
    return {
      success: false,
      status: 400,
      message: "This invoice has no email address for the payment receipt.",
    };
  }

  try {
    const checkout = await paystackProvider.initializeInvoicePayment({
      email,
      amountKobo: invoice.balanceKobo,
      reference,
      callbackUrl: `${origin}/pay/${token}`,
      metadata: {
        invoiceId: invoice._id.toString(),
        paymentId: payment._id.toString(),
      },
    });
    return { success: true, authorizationUrl: checkout.authorizationUrl };
  } catch (error) {
    payment.status = "failed";
    await payment.save();
    logger.error({ err: error, reference }, "Invoice checkout failed");
    return {
      success: false,
      status: 502,
      message: "The payment provider could not start this checkout.",
    };
  }
};
