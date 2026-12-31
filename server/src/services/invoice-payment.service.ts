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
import paymentModel, { type IPayment } from "../models/payment.model.js";
import storeModel from "../models/store.model.js";
import tenantModel from "../models/tenant.model.js";
import authUserModel from "../models/auth-user.model.js";
import type { ProviderPaymentEvent } from "../types/subscription.js";
import { applyPaymentAllocation } from "./invoice.service.js";
import { summarizeAllocation } from "../libs/invoice.js";
import { runInTransaction, txOptions } from "../libs/transaction.js";
import { cancelWorkflow } from "../workflows/client.js";
import { EmailService } from "./email.service.js";
import { createNotification } from "./notification-feed.service.js";
import { recordAudit } from "./audit.service.js";
import { captureServerEvent } from "../config/analytics.js";
import { formatNairaFromKobo } from "../libs/payment-metrics.js";
import { paystackProvider } from "./paystack.provider.js";
import { isStoreInScope, type StoreScope } from "../libs/store-scope.js";
import { isTenantSuspended } from "./account-access.service.js";
import { isOnlineCollectionsCapped } from "../libs/kyc.js";
import { maybeSendCollectionThresholdWarning } from "./verification.service.js";
import type { WebhookProcessorResult } from "../types/webhook.js";

type ServiceError = { success: false; status: number; message: string };

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

const PAYABLE_STATUSES = ["sent", "partial"];

const isPayable = (status: string): boolean =>
  PAYABLE_STATUSES.includes(status);

const ownerEmailAndPhone = async (tenantId: Types.ObjectId) => {
  const tenant = await tenantModel
    .findById(tenantId)
    .select(
      "owner payoutAccount paystackSubaccountCode paymentsSuspendedAt onlineCollectionsKobo verificationTier",
    )
    .lean();
  const collectionState = {
    onlineCollectionsKobo: tenant?.onlineCollectionsKobo ?? 0,
    verificationTier: tenant?.verificationTier ?? 0,
  };
  if (!tenant?.owner) {
    return {
      email: undefined,
      phone: undefined,
      payoutAccount: tenant?.payoutAccount ?? null,
      subaccountCode: tenant?.paystackSubaccountCode,
      paymentsSuspended: Boolean(tenant?.paymentsSuspendedAt),
      ...collectionState,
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
    ...collectionState,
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
      tenantId: invoice.tenantId.toString(),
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
    storeId: invoice.storeId.toString(),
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
  scope: StoreScope = null,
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
  const invoiceObjectId = new Types.ObjectId(invoiceId);

  // Fast path for a replay: the first attempt already recorded this saved
  // offline payment. Checked before the invoice state, because the first
  // attempt may already have paid it.
  if (input.idempotencyKey) {
    const existing = await paymentModel.findOne({
      tenantId: tenantObjectId,
      idempotencyKey: input.idempotencyKey,
    });
    if (existing) {
      if (scope !== null) {
        const replayInvoice = await invoiceModel
          .findOne({ _id: existing.invoiceId, tenantId: tenantObjectId })
          .select("storeId")
          .lean();
        if (
          !replayInvoice ||
          !isStoreInScope(scope, replayInvoice.storeId.toString())
        ) {
          return { success: false, status: 404, message: "Invoice not found." };
        }
      }
      return {
        success: true,
        message: "Payment recorded.",
        ...summarizeAllocation(existing.amountKobo, existing.allocations),
      };
    }
  }

  type RecordOutcome =
    | { kind: "error"; error: ServiceError }
    | { kind: "replay"; payment: IPayment }
    | {
        kind: "recorded";
        payment: IPayment;
        invoice: IInvoice;
        allocation: Awaited<ReturnType<typeof applyPaymentAllocation>>;
      };

  let outcome: RecordOutcome;
  try {
    outcome = await runInTransaction<RecordOutcome>(async (session) => {
      if (input.idempotencyKey) {
        const existing = await paymentModel
          .findOne({ tenantId: tenantObjectId, idempotencyKey: input.idempotencyKey })
          .session(session ?? null);
        if (existing) return { kind: "replay", payment: existing };
      }

      const invoice = await invoiceModel
        .findOne({ _id: invoiceObjectId, tenantId: tenantObjectId })
        .session(session ?? null);
      if (!invoice || !isStoreInScope(scope, invoice.storeId.toString())) {
        return {
          kind: "error",
          error: { success: false, status: 404, message: "Invoice not found." },
        };
      }
      if (!isPayable(invoice.status)) {
        return {
          kind: "error",
          error: {
            success: false,
            status: 409,
            message: "This invoice cannot receive a payment.",
          },
        };
      }

      const reference = `${input.method === "cash" ? "CASH" : "MAN"}-${crypto.randomUUID()}`;
      const [payment] = await paymentModel.create(
        [
          {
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
          },
        ],
        txOptions(session),
      );

      const allocation = await applyPaymentAllocation({
        tenantId: tenantObjectId,
        invoice,
        amountKobo: input.amountKobo,
        source: input.method,
        session,
      });

      const paidAt = new Date();
      payment.status = "succeeded";
      payment.paidAt = paidAt;
      payment.allocations = allocation.allocations;
      await payment.save(txOptions(session));

      return { kind: "recorded", payment, invoice, allocation };
    });
  } catch (error) {
    // Two deliveries of the same saved payment raced; the unique key let only
    // one through, so answer the loser with the winner's result.
    if (isDuplicateKeyError(error) && input.idempotencyKey) {
      const replay = await paymentModel.findOne({
        tenantId: tenantObjectId,
        idempotencyKey: input.idempotencyKey,
      });
      if (replay) {
        outcome = { kind: "replay", payment: replay };
      } else {
        throw error;
      }
    } else {
      throw error;
    }
  }

  if (outcome.kind === "error") return outcome.error;
  if (outcome.kind === "replay") {
    return {
      success: true,
      message: "Payment recorded.",
      ...summarizeAllocation(
        outcome.payment.amountKobo,
        outcome.payment.allocations,
      ),
    };
  }

  const { payment, invoice, allocation } = outcome;
  // Side effects run only after the transaction committed, so a rolled-back
  // payment never sends a receipt, notifies the team, or writes an audit row.
  for (const runId of allocation.reminderWorkflowRunIds) {
    await cancelWorkflow(runId);
  }
  await sendReceiptEmail(invoice, input.amountKobo, payment.paidAt!);
  await notifyPayment(invoice, input.amountKobo, payment._id.toString(), userId);

  await recordAudit({
    tenantId,
    actorId: userId,
    storeId: invoice.storeId.toString(),
    action: "payment_recorded",
    targetType: "payment",
    targetId: payment._id.toString(),
    summary: `Recorded a ${input.method} payment of ${formatNairaFromKobo(input.amountKobo)} on invoice ${invoice.number}`,
    metadata: {
      amountKobo: input.amountKobo,
      method: input.method,
      invoice: invoice.number,
      reference: payment.reference,
    },
  });

  return {
    success: true,
    message: "Payment recorded.",
    allocatedKobo: allocation.allocatedKobo,
    surplusKobo: allocation.surplusKobo,
  };
};

/**
 * Applies a provider payment to its invoice.
 *
 * Paystack can deliver the same event twice, and two deliveries can overlap.
 * The claim, invoice credits and payment status run in one transaction, so a
 * crash rolls the whole movement back and the next delivery retries cleanly
 * instead of leaving a half-applied payment. The claim lease stays as a second
 * guard and is cleared inside the same transaction. Receipt, notification and
 * audit run only after the commit.
 */
const PAYMENT_CLAIM_MS = 2 * 60_000;

type InvoiceWebhookOutcome =
  | { kind: "skipped"; tenantId: string }
  | { kind: "mismatch"; expected: number; tenantId: string }
  | { kind: "missing_invoice"; tenantId: string }
  | {
      kind: "applied";
      payment: IPayment;
      invoice: IInvoice;
      allocation: Awaited<ReturnType<typeof applyPaymentAllocation>>;
    };

export const processInvoicePaymentEvent = async (
  event: ProviderPaymentEvent,
  options: {
    /**
     * Commit the local payment state but skip the post-commit side effects
     * (workflow cancellation, receipt email, notification, processor audit
     * row). Admin local replays use this so they never call providers or
     * duplicate the support-audit row.
     */
    localOnly?: boolean;
  } = {},
): Promise<WebhookProcessorResult> => {
  const base = {
    processor: "invoice" as const,
    eventType: "charge.success",
    ...(event.type === "payment.succeeded"
      ? { reference: event.reference }
      : {}),
  };
  if (event.type !== "payment.succeeded") {
    return { ...base, outcome: "ignored" };
  }

  const outcome = await runInTransaction<InvoiceWebhookOutcome>(async (session) => {
    const payment = await paymentModel
      .findOne({ reference: event.reference, provider: "paystack" })
      .session(session ?? null);
    if (!payment || payment.status !== "pending") {
      return payment
        ? { kind: "skipped", tenantId: payment.tenantId.toString() }
        : { kind: "skipped", tenantId: "" };
    }

    if (event.amount !== payment.amountKobo || event.currency !== "NGN") {
      return {
        kind: "mismatch",
        expected: payment.amountKobo,
        tenantId: payment.tenantId.toString(),
      };
    }

    const invoice = await invoiceModel
      .findById(payment.invoiceId)
      .session(session ?? null);
    if (!invoice) {
      return { kind: "missing_invoice", tenantId: payment.tenantId.toString() };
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
      { ...txOptions(session), returnDocument: "after" },
    );
    // Another delivery already claimed (or finished) this payment.
    if (!claim) return { kind: "skipped", tenantId: payment.tenantId.toString() };

    const allocation = await applyPaymentAllocation({
      tenantId: invoice.tenantId,
      invoice,
      amountKobo: event.amount,
      source: "paystack",
      session,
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
      txOptions(session),
    );

    // Lifetime online collections drive the KYC threshold and cap. Only an
    // applied (non-duplicate) payment increments it, in the same transaction.
    await tenantModel.updateOne(
      { _id: invoice.tenantId },
      { $inc: { onlineCollectionsKobo: event.amount } },
      txOptions(session),
    );

    return { kind: "applied", payment: claim, invoice, allocation };
  });

  const tenantScope =
    "tenantId" in outcome && outcome.tenantId
      ? { tenantId: outcome.tenantId }
      : {};
  if (outcome.kind === "skipped") {
    return {
      ...base,
      ...tenantScope,
      outcome: outcome.tenantId ? "duplicate" : "ignored",
    };
  }
  if (outcome.kind === "mismatch") {
    logger.error(
      {
        reference: event.reference,
        expected: outcome.expected,
        received: event.amount,
      },
      "Invoice payment amount did not match the checkout",
    );
    return { ...base, ...tenantScope, outcome: "mismatch" };
  }
  if (outcome.kind === "missing_invoice") {
    logger.error(
      { reference: event.reference },
      "Invoice payment had no invoice",
    );
    return { ...base, ...tenantScope, outcome: "ignored" };
  }

  const { payment, invoice, allocation } = outcome;
  if (!options.localOnly) {
    for (const runId of allocation.reminderWorkflowRunIds) {
      await cancelWorkflow(runId);
    }
    await sendReceiptEmail(invoice, event.amount, event.paidAt);
    await notifyPayment(
      invoice,
      event.amount,
      payment._id.toString(),
      payment.recordedBy?.toString() ?? `tenant:${invoice.tenantId.toString()}`,
    );

    // Customer-initiated: no user made this happen, so the actor is the
    // platform (Paystack's webhook) and the row says so rather than blaming a
    // person.
    await recordAudit({
      tenantId: invoice.tenantId.toString(),
      actorId: payment.recordedBy?.toString() ?? null,
      ...(payment.recordedBy ? {} : { actorRole: "system" as const }),
      storeId: invoice.storeId.toString(),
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

    await maybeSendCollectionThresholdWarning(invoice.tenantId.toString());
  }

  return {
    ...base,
    tenantId: invoice.tenantId.toString(),
    outcome: "applied",
  };
};

export const getPublicInvoiceService = async (token: string) => {
  const invoice = await invoiceModel.findOne({
    tokenHash: invoiceTokenHash(token),
  });
  if (!invoice) return null;
  // A suspended tenant's public page looks exactly like an unknown token.
  if (await isTenantSuspended(invoice.tenantId)) return null;

  const store = await storeModel
    .findById(invoice.storeId)
    .select("businessName store.location address logo")
    .lean();
  const contact = await ownerEmailAndPhone(invoice.tenantId);
  const onlineCapped = isOnlineCollectionsCapped(
    {
      onlineCollectionsKobo: contact.onlineCollectionsKobo,
      verificationTier: contact.verificationTier,
    },
    invoice.balanceKobo,
  );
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
    // A trader whose online payments are paused or whose unverified KYC cap
    // is reached still gets bank transfer: the page falls back to the account
    // details below.
    onlinePaymentEnabled:
      Boolean(contact.subaccountCode) &&
      !contact.paymentsSuspended &&
      !onlineCapped,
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
    carriedOutKobo: invoice.carriedOutKobo ?? 0,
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
  // Suspended tenants cannot start a payment, and no pending row is created.
  if (await isTenantSuspended(invoice.tenantId)) {
    return { success: false, status: 404, message: "Invoice not found." };
  }
  if (!isPayable(invoice.status) || invoice.balanceKobo <= 0) {
    return {
      success: false,
      status: 409,
      message: "This invoice is not open for payment.",
    };
  }

  const contact = await ownerEmailAndPhone(invoice.tenantId);
  if (contact.paymentsSuspended) {
    return {
      success: false,
      status: 403,
      message:
        "Online payments are paused for this business. Pay by bank transfer using the details on the bill.",
    };
  }
  if (
    isOnlineCollectionsCapped(
      {
        onlineCollectionsKobo: contact.onlineCollectionsKobo,
        verificationTier: contact.verificationTier,
      },
      invoice.balanceKobo,
    )
  ) {
    return {
      success: false,
      status: 403,
      message:
        "Online payments are paused for this business. Pay by bank transfer using the details on the bill.",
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
