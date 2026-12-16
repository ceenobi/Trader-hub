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
import authUserModel from "../models/auth-user.model.js";
import type { ProviderPaymentEvent } from "../types/subscription.js";
import { applyPaymentAllocation } from "./invoice.service.js";
import { summarizeAllocation } from "../libs/invoice.js";
import { EmailService } from "./email.service.js";
import { createNotification } from "./notification-feed.service.js";
import { recordAudit } from "./audit.service.js";
import { captureServerEvent } from "../config/analytics.js";
import { formatNairaFromKobo } from "../libs/payment-metrics.js";
import { paystackProvider } from "./paystack.provider.js";

type ServiceError = { success: false; status: number; message: string };

const PAYABLE_STATUSES = ["sent", "partial"];

const isPayable = (status: string): boolean =>
  PAYABLE_STATUSES.includes(status);

const ownerEmailAndPhone = async (tenantId: Types.ObjectId) => {
  const tenant = await tenantModel
    .findById(tenantId)
    .select("owner payoutAccount paystackSubaccountCode paymentsSuspendedAt")
    .lean();
  if (!tenant?.owner) {
    return {
      email: undefined,
      phone: undefined,
      payoutAccount: tenant?.payoutAccount ?? null,
      subaccountCode: tenant?.paystackSubaccountCode,
      paymentsSuspended: Boolean(tenant?.paymentsSuspendedAt),
    };
  }
  const owner = await authUserModel
    .findById(tenant.owner)
    .select("email phone")
    .lean();
  return {
    email: owner?.email,
    phone: owner?.phone,
    payoutAccount: tenant.payoutAccount ?? null,
    subaccountCode: tenant.paystackSubaccountCode,
    paymentsSuspended: Boolean(tenant.paymentsSuspendedAt),
  };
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
        .select("businessName logo")
        .lean(),
      invoiceModel.findById(invoice._id).select("balanceKobo").lean(),
    ]);
    const token = createInvoiceToken(
      invoice._id.toString(),
      invoice.tokenVersion,
    );
    await EmailService.sendReceiptEmail({
      to,
      businessName: store?.businessName ?? "Ownashop business",
      customerName: invoice.customerSnapshot.name,
      invoiceNumber: invoice.number,
      amountKobo,
      balanceKobo: fresh?.balanceKobo ?? invoice.balanceKobo,
      paidAt,
      payLink: invoicePayUrl(token),
      logoUrl: store?.logo?.url,
    });
  } catch (error) {
    logger.error(
      { err: error, invoiceId: invoice._id.toString() },
      "Receipt email could not be queued",
    );
  }
};

/** In-app history entry for the team; never blocks the payment itself. */
const notifyPayment = (
  invoice: IInvoice,
  amountKobo: number,
  paymentId: string,
  distinctId: string,
) => {
  captureServerEvent(distinctId, "payment_received", {
    tenantId: invoice.tenantId.toString(),
    invoiceId: invoice._id.toString(),
    paymentId,
    amountKobo,
  });
  return createNotification({
    tenantId: invoice.tenantId,
    type: "payment_received",
    title: `${formatNairaFromKobo(amountKobo)} received`,
    message: `${invoice.number} · ${invoice.customerSnapshot.name}`,
    href: `/dashboard/invoices/${invoice._id.toString()}`,
    dedupeKey: `payment_received:${paymentId}`,
  });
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

  // A saved offline payment can be sent more than once (the phone may not know
  // whether the first attempt reached us). The key makes the replay return the
  // original result instead of recording a second payment. Checked before the
  // invoice state, because the first attempt may already have paid it.
  if (input.idempotencyKey) {
    const existing = await paymentModel.findOne({
      tenantId: tenantObjectId,
      idempotencyKey: input.idempotencyKey,
    });
    if (existing) {
      return {
        success: true,
        message: "Payment recorded.",
        ...summarizeAllocation(existing.amountKobo, existing.allocations),
      };
    }
  }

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
  let payment;
  try {
    payment = await paymentModel.create({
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
      ...(input.idempotencyKey && { idempotencyKey: input.idempotencyKey }),
    });
  } catch (error) {
    // Two deliveries of the same saved payment raced; the unique key let only
    // one through, so answer the loser with the winner's result.
    const duplicate =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === 11000;
    if (duplicate && input.idempotencyKey) {
      const replay = await paymentModel.findOne({
        tenantId: tenantObjectId,
        idempotencyKey: input.idempotencyKey,
      });
      if (replay) {
        return {
          success: true,
          message: "Payment recorded.",
          ...summarizeAllocation(replay.amountKobo, replay.allocations),
        };
      }
    }
    throw error;
  }

  const allocation = await applyPaymentAllocation({
    tenantId: tenantObjectId,
    invoice,
    amountKobo: input.amountKobo,
    source: input.method,
  });

  const paidAt = new Date();
  payment.status = "succeeded";
  payment.paidAt = paidAt;
  payment.allocations = allocation.allocations;
  await payment.save();
  await sendReceiptEmail(invoice, input.amountKobo, paidAt);
  await notifyPayment(invoice, input.amountKobo, payment._id.toString(), userId);

  await recordAudit({
    tenantId,
    actorId: userId,
    action: "payment_recorded",
    targetType: "payment",
    targetId: payment._id.toString(),
    summary: `Recorded a ${input.method} payment of ${formatNairaFromKobo(input.amountKobo)} on invoice ${invoice.number}`,
    metadata: {
      amountKobo: input.amountKobo,
      method: input.method,
      invoice: invoice.number,
      reference,
    },
  });

  return {
    success: true,
    message: "Payment recorded.",
    ...allocation,
  };
};

/**
 * Applies a provider payment to its invoice.
 *
 * Paystack can deliver the same event twice, and two deliveries can overlap.
 * The claim lease is what makes that safe: only one delivery can move the
 * payment out of `pending`, so the invoice is credited exactly once. If the
 * process dies mid-allocation the lease expires and the next delivery retries
 * instead of the payment being stuck forever.
 */
const PAYMENT_CLAIM_MS = 2 * 60_000;

export const processInvoicePaymentEvent = async (
  event: ProviderPaymentEvent,
): Promise<void> => {
  if (event.type !== "payment.succeeded") return;

  const payment = await paymentModel.findOne({
    reference: event.reference,
    provider: "paystack",
  });
  if (!payment) return;
  if (payment.status !== "pending") return;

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

  const now = new Date();
  const claimToken = new Types.ObjectId().toString();
  const claim = await paymentModel.findOneAndUpdate(
    {
      _id: payment._id,
      status: "pending",
      $or: [
        { claimExpiresAt: { $exists: false } },
        { claimExpiresAt: null },
        { claimExpiresAt: { $lt: now } },
      ],
    },
    {
      $set: {
        claimToken,
        claimExpiresAt: new Date(now.getTime() + PAYMENT_CLAIM_MS),
      },
    },
    { returnDocument: "after" },
  );
  // Another delivery already claimed (or finished) this payment.
  if (!claim) return;

  const allocation = await applyPaymentAllocation({
    tenantId: invoice.tenantId,
    invoice,
    amountKobo: event.amount,
    source: "paystack",
  });

  await paymentModel.updateOne(
    { _id: payment._id, claimToken },
    {
      $set: {
        status: "succeeded",
        paidAt: event.paidAt,
        channel: "paystack",
        allocations: allocation.allocations,
      },
      $unset: { claimToken: 1, claimExpiresAt: 1 },
    },
  );
  await sendReceiptEmail(invoice, event.amount, event.paidAt);
  await notifyPayment(
    invoice,
    event.amount,
    payment._id.toString(),
    payment.recordedBy?.toString() ?? `tenant:${invoice.tenantId.toString()}`,
  );

  // Customer-initiated: no user made this happen, so the actor is the platform
  // (Paystack's webhook) and the row says so rather than blaming a person.
  await recordAudit({
    tenantId: invoice.tenantId.toString(),
    actorId: payment.recordedBy?.toString() ?? null,
    ...(payment.recordedBy ? {} : { actorRole: "system" as const }),
    action: "payment_recorded",
    targetType: "payment",
    targetId: payment._id.toString(),
    summary: `Received an online payment of ${formatNairaFromKobo(event.amount)} on invoice ${invoice.number}`,
    metadata: {
      amountKobo: event.amount,
      method: "paystack",
      invoice: invoice.number,
      reference: event.reference,
    },
  });
};

export const getPublicInvoiceService = async (token: string) => {
  const invoice = await invoiceModel.findOne({
    tokenHash: invoiceTokenHash(token),
  });
  if (!invoice) return null;

  const store = await storeModel
    .findById(invoice.storeId)
    .select("businessName store.location address logo")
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
    // A trader whose online payments are paused still gets bank transfer: the
    // page falls back to the account details below.
    onlinePaymentEnabled:
      Boolean(contact.subaccountCode) && !contact.paymentsSuspended,
    business: {
      name: store?.businessName ?? "Ownashop business",
      location: store?.store.location ?? "",
      address: store?.address ?? "",
      phone: contact.phone ?? null,
      logoUrl: store?.logo?.url ?? null,
      bankAccount: contact.payoutAccount ?? null,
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
): Promise<
  { success: true; authorizationUrl: string; amountKobo: number } | ServiceError
> => {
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

  if (contact.paymentsSuspended) {
    payment.status = "failed";
    await payment.save();
    return {
      success: false,
      status: 403,
      message:
        "Online payments are paused for this business. Pay by bank transfer using the details on the bill.",
    };
  }

  if (!contact.subaccountCode) {
    payment.status = "failed";
    await payment.save();
    return {
      success: false,
      status: 400,
      message:
        "This business has not enabled online payments. Pay by bank transfer using the details on the bill.",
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
      subaccountCode: contact.subaccountCode,
    });
    return { success: true, authorizationUrl: checkout.authorizationUrl, amountKobo: invoice.balanceKobo };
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
