/**
 * Reconcile invoices created with `carryPreviousBalance` before carried
 * balances were consolidated.
 *
 * Older data copied a customer's open balance into a new invoice but left the
 * older bills open, so the same debt was counted twice. This script closes the
 * older open bills as `carried`, records `carriedFrom` on the newer bill, and
 * resizes the newer bill's carried balance/total to the debt still open on the
 * older bills. Any amount paid on the older bills since the carry is reflected
 * in the reduced total; the invariant is:
 *
 *   subtotal - discount + carriedBalanceKobo = totalKobo
 *   sum(open balances) = true customer debt
 *
 * If the legacy bill was already carried into a newer, consolidated bill, the
 * newer bill's `carriedFrom` entry, carried balance, and total are shrunk to
 * match; any overpayment created by the shrink is moved to customer credit.
 * Void and draft bills are never touched.
 *
 * Invoices created after the fix already have `carriedFrom` (or no carry) and
 * are skipped, so the script is idempotent.
 *
 * Run once against an existing database:
 *   npm run migrate:carried-balances
 *   npm run migrate:carried-balances -- --dry-run
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import mongoose, { type ClientSession, type Types } from "mongoose";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import {
  invoiceBalanceKobo,
  nextInvoiceStatus,
} from "../libs/invoice.js";
import { planReversal } from "../libs/chargeback.js";
import { runInTransaction, txOptions } from "../libs/transaction.js";
import customerModel from "../models/customer.model.js";
import invoiceModel, {
  type IInvoice,
  type InvoiceCarrySource,
} from "../models/invoice.model.js";
import paymentModel, { type IPayment } from "../models/payment.model.js";
import type { PaymentAllocation } from "../types/invoice.js";

const dryRunFlag = process.argv.includes("--dry-run");
const OPEN_STATUSES = ["sent", "partial"];
const SKIPPED_STATUSES = ["void", "draft"];

export type ReconcileResult = {
  number: string;
  previousCarriedKobo: number;
  stillOwedKobo: number;
  newTotalKobo: number;
  sources: Array<{ number: string; balanceKobo: number }>;
  creditedKobo: number;
  cascadedTo: string[];
};

export type MigrationSummary = {
  candidates: number;
  reconciled: number;
  skipped: number;
  closedSources: number;
  creditedKobo: number;
  results: ReconcileResult[];
};

type ReadContext = {
  session: ClientSession | null;
  dryRun: boolean;
  overlay: Map<string, IInvoice> | null;
};

type NormalizeContext = ReadContext & {
  now: Date;
  visited: Set<string>;
  cascadedTo: string[];
  creditedKobo: { value: number };
};

const compareInvoiceOrder = (left: IInvoice, right: IInvoice): number => {
  const timeDiff = left.createdAt.getTime() - right.createdAt.getTime();
  if (timeDiff !== 0) return timeDiff;
  const leftId = left._id.toString();
  const rightId = right._id.toString();
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
};

/**
 * Dry runs keep pending mutations in an overlay so later candidates see the
 * same state the real run would have written, without touching the database.
 */
const mergeInvoiceResults = (
  dbInvoices: IInvoice[],
  predicate: (invoice: IInvoice) => boolean,
  overlay: Map<string, IInvoice> | null,
): IInvoice[] => {
  const byId = new Map<string, IInvoice>();
  for (const invoice of dbInvoices) byId.set(invoice._id.toString(), invoice);
  if (overlay) {
    for (const invoice of overlay.values()) {
      byId.set(invoice._id.toString(), invoice);
    }
  }
  return [...byId.values()].filter(predicate).sort(compareInvoiceOrder);
};

const matchesOpenSource = (
  candidate: IInvoice,
  invoice: Pick<IInvoice, "_id" | "tenantId" | "customerId" | "createdAt">,
): boolean => {
  if (candidate.tenantId.toString() !== invoice.tenantId.toString()) {
    return false;
  }
  if (
    (candidate.customerId?.toString() ?? "") !==
    (invoice.customerId?.toString() ?? "")
  ) {
    return false;
  }
  if (!OPEN_STATUSES.includes(candidate.status)) return false;
  if (candidate.balanceKobo <= 0) return false;
  if (candidate._id.toString() === invoice._id.toString()) return false;
  const candidateTime = candidate.createdAt.getTime();
  const invoiceTime = invoice.createdAt.getTime();
  if (candidateTime !== invoiceTime) return candidateTime < invoiceTime;
  return candidate._id.toString() < invoice._id.toString();
};

const matchesDependent = (candidate: IInvoice, source: IInvoice): boolean => {
  if (candidate.tenantId.toString() !== source.tenantId.toString()) {
    return false;
  }
  if (SKIPPED_STATUSES.includes(candidate.status)) return false;
  if (candidate._id.toString() === source._id.toString()) return false;
  return (candidate.carriedFrom ?? []).some(
    (entry) => entry.invoiceId.toString() === source._id.toString(),
  );
};

/** Older open bills whose balances belong on this invoice. */
const openSourcesFor = async (
  invoice: Pick<IInvoice, "_id" | "tenantId" | "customerId" | "createdAt">,
  ctx: ReadContext,
) => {
  const dbInvoices = await invoiceModel
    .find({
      tenantId: invoice.tenantId,
      customerId: invoice.customerId,
      status: { $in: OPEN_STATUSES },
      balanceKobo: { $gt: 0 },
      _id: { $ne: invoice._id },
      $or: [
        { createdAt: { $lt: invoice.createdAt } },
        { createdAt: invoice.createdAt, _id: { $lt: invoice._id } },
      ],
    })
    .sort({ createdAt: 1, _id: 1 })
    .session(ctx.session ?? null);
  return mergeInvoiceResults(
    dbInvoices,
    (candidate) => matchesOpenSource(candidate, invoice),
    ctx.overlay,
  );
};

/** Active newer bills that absorbed part of this invoice's balance. */
const activeDependentsOf = async (invoice: IInvoice, ctx: ReadContext) => {
  const dbInvoices = await invoiceModel
    .find({
      tenantId: invoice.tenantId,
      "carriedFrom.invoiceId": invoice._id,
      status: { $nin: SKIPPED_STATUSES },
      _id: { $ne: invoice._id },
    })
    .sort({ createdAt: 1, _id: 1 })
    .session(ctx.session ?? null);
  return mergeInvoiceResults(
    dbInvoices,
    (candidate) => matchesDependent(candidate, invoice),
    ctx.overlay,
  );
};

const loadInvoiceForMigration = async (
  invoiceId: Types.ObjectId,
  ctx: ReadContext,
): Promise<IInvoice | null> => {
  const key = invoiceId.toString();
  const overlaid = ctx.dryRun ? ctx.overlay?.get(key) : undefined;
  if (overlaid) return overlaid;
  const invoice = await invoiceModel
    .findOne({ _id: invoiceId })
    .session(ctx.session ?? null);
  if (invoice && ctx.dryRun) ctx.overlay?.set(key, invoice);
  return invoice;
};

const saveInvoiceForMigration = async (
  invoice: IInvoice,
  ctx: ReadContext,
): Promise<void> => {
  if (ctx.dryRun) {
    ctx.overlay?.set(invoice._id.toString(), invoice);
    return;
  }
  await invoice.save(txOptions(ctx.session));
};

/**
 * When migration moves part of an invoice's paid amount to customer credit,
 * shrink the succeeded payments' allocations to that invoice by the same
 * amount. A later refund/chargeback then reverses only what the invoice still
 * holds and takes the rest off customer credit (the unallocated portion),
 * instead of reopening more than was paid and leaving credit behind.
 *
 * Only the not-yet-reversed portion of an allocation is shrunk: money already
 * refunded/charged back has already reopened the invoice and must stay on the
 * invoice side of the reversal plan. Payments from before allocations existed
 * fall back to their own invoice, so their allocation is materialized first.
 */
const shrinkPaymentAllocations = async ({
  invoice,
  excessKobo,
  session,
  dryRun,
}: {
  invoice: IInvoice;
  excessKobo: number;
  session: ClientSession | null;
  dryRun: boolean;
}): Promise<void> => {
  if (excessKobo <= 0 || dryRun) return;
  const invoiceId = invoice._id.toString();
  const payments: IPayment[] = await paymentModel
    .find({
      tenantId: invoice.tenantId,
      status: "succeeded",
      $or: [
        { "allocations.invoiceId": invoiceId },
        { invoiceId: invoice._id, allocations: { $size: 0 } },
        { invoiceId: invoice._id, allocations: { $exists: false } },
      ],
    })
    .sort({ createdAt: -1, _id: -1 })
    .session(session ?? null);

  let remaining = excessKobo;
  for (const payment of payments) {
    if (remaining <= 0) break;
    const effectiveAllocations: PaymentAllocation[] = payment.allocations?.length
      ? payment.allocations.map((allocation) => ({
          invoiceId: allocation.invoiceId.toString(),
          amountKobo: allocation.amountKobo,
        }))
      : [
          {
            invoiceId: payment.invoiceId.toString(),
            amountKobo: payment.amountKobo,
          },
        ];

    const allocatedToInvoice = effectiveAllocations
      .filter((allocation) => allocation.invoiceId === invoiceId)
      .reduce((total, allocation) => total + allocation.amountKobo, 0);
    if (allocatedToInvoice <= 0) continue;

    const alreadyReversedKobo = Math.max(0, payment.refundedKobo ?? 0);
    const priorReversedOnInvoice =
      alreadyReversedKobo > 0
        ? planReversal({
            allocations: effectiveAllocations,
            paidInvoiceId: payment.invoiceId.toString(),
            amountKobo: alreadyReversedKobo,
          })
            .invoiceReversals.filter(
              (reversal) => reversal.invoiceId === invoiceId,
            )
            .reduce((total, reversal) => total + reversal.amountKobo, 0)
        : 0;
    const unreversedKobo = Math.max(
      0,
      allocatedToInvoice - priorReversedOnInvoice,
    );
    const shrink = Math.min(unreversedKobo, remaining);
    if (shrink <= 0) continue;

    if (!payment.allocations?.length) {
      payment.allocations = effectiveAllocations.map((allocation) => ({
        invoiceId: allocation.invoiceId,
        amountKobo: allocation.amountKobo,
      }));
    }
    let toShrink = shrink;
    for (const allocation of payment.allocations) {
      if (toShrink <= 0) break;
      if (allocation.invoiceId.toString() !== invoiceId) continue;
      const take = Math.min(allocation.amountKobo, toShrink);
      allocation.amountKobo -= take;
      toShrink -= take;
    }
    remaining -= shrink;
    await payment.save(txOptions(session));
  }

  if (remaining > 0) {
    logger.warn(
      { invoiceId, remainingKobo: remaining },
      "Could not fully shrink payment allocations for credited overpayment",
    );
  }
};

/**
 * After an invoice's total shrinks, keep it and every newer bill that carried
 * from it consistent: carried-out amounts cannot exceed what is unpaid, newer
 * `carriedFrom` entries shrink with it, and any overpayment becomes customer
 * credit instead of silently clamping to zero.
 */
const normalizeAfterTotalChange = async (
  invoice: IInvoice,
  ctx: NormalizeContext,
): Promise<void> => {
  if (invoice.status === "void" || invoice.status === "draft") return;
  const id = invoice._id.toString();
  if (ctx.visited.has(id)) return;
  ctx.visited.add(id);

  const paid = Math.max(0, invoice.amountPaidKobo);
  const carriedOut = Math.max(0, invoice.carriedOutKobo ?? 0);
  const maxCarryOut = Math.max(0, invoice.totalKobo - paid);
  const desiredCarriedOut = Math.min(carriedOut, maxCarryOut);
  let reduction = carriedOut - desiredCarriedOut;
  invoice.carriedOutKobo = desiredCarriedOut;

  if (reduction > 0) {
    const dependents = await activeDependentsOf(invoice, ctx);
    for (const dependent of dependents) {
      if (reduction <= 0) break;
      const entry = (dependent.carriedFrom ?? []).find(
        (source: InvoiceCarrySource) => source.invoiceId.toString() === id,
      );
      if (!entry) continue;
      const shrink = Math.min(entry.amountKobo, reduction);
      if (shrink <= 0) continue;

      entry.amountKobo -= shrink;
      dependent.carriedFrom = (dependent.carriedFrom ?? []).filter(
        (source: InvoiceCarrySource) => source.amountKobo > 0,
      );
      dependent.carriedBalanceKobo = Math.max(
        0,
        dependent.carriedBalanceKobo - shrink,
      );
      dependent.totalKobo = Math.max(0, dependent.totalKobo - shrink);
      reduction -= shrink;
      ctx.cascadedTo.push(dependent.number);

      // The newer bill's total shrank too: it may itself have carried out to
      // another bill or now hold an overpayment.
      await normalizeAfterTotalChange(dependent, ctx);
    }
  }

  // Money paid beyond what this bill can absorb becomes customer credit.
  const excess = Math.max(
    0,
    invoice.amountPaidKobo -
      (invoice.totalKobo - (invoice.carriedOutKobo ?? 0)),
  );
  if (excess > 0) {
    invoice.amountPaidKobo -= excess;
    ctx.creditedKobo.value += excess;
    await shrinkPaymentAllocations({
      invoice,
      excessKobo: excess,
      session: ctx.session,
      dryRun: ctx.dryRun,
    });
    if (invoice.customerId && !ctx.dryRun) {
      await customerModel.updateOne(
        { _id: invoice.customerId, tenantId: invoice.tenantId },
        { $inc: { creditBalanceKobo: excess } },
        txOptions(ctx.session),
      );
    }
    invoice.events.push({
      type: "payment",
      message:
        "Overpayment moved to customer credit after carried balances were reconciled",
      amountKobo: excess,
      createdAt: ctx.now,
    });
  }

  invoice.balanceKobo = invoiceBalanceKobo({
    totalKobo: invoice.totalKobo,
    amountPaidKobo: invoice.amountPaidKobo,
    carriedOutKobo: invoice.carriedOutKobo ?? 0,
  });
  invoice.status = nextInvoiceStatus({
    totalKobo: invoice.totalKobo,
    amountPaidKobo: invoice.amountPaidKobo,
    carriedOutKobo: invoice.carriedOutKobo ?? 0,
  });
  if (invoice.status !== "paid") invoice.paidAt = undefined;
  else if (!invoice.paidAt) invoice.paidAt = ctx.now;

  await saveInvoiceForMigration(invoice, ctx);
};

const reconcileLegacyCarriedInvoiceWithContext = async (
  invoiceId: Types.ObjectId,
  ctx: ReadContext & { now: Date },
): Promise<ReconcileResult | null> => {
  // Read and compute everything inside the transaction so a retry never
  // works from stale balances.
  const invoice = await loadInvoiceForMigration(invoiceId, ctx);
  if (!invoice || !invoice.customerId) return null;
  // Already reconciled (new-format carry) or nothing left to carry.
  if ((invoice.carriedFrom ?? []).length > 0) return null;
  if (invoice.carriedBalanceKobo <= 0) return null;
  // Cancelled and draft bills must never be resurrected or receive debt.
  if (SKIPPED_STATUSES.includes(invoice.status)) return null;

  const sources = await openSourcesFor(invoice, ctx);
  const stillOwedKobo = sources.reduce(
    (total, source) => total + source.balanceKobo,
    0,
  );
  const previousCarriedKobo = invoice.carriedBalanceKobo;
  // Total = goods + original carry, so swapping the carry for what is still
  // owed removes only debt that no longer exists.
  const newTotalKobo =
    invoice.totalKobo - (previousCarriedKobo - stillOwedKobo);
  const result: ReconcileResult = {
    number: invoice.number,
    previousCarriedKobo,
    stillOwedKobo,
    newTotalKobo,
    sources: sources.map((source) => ({
      number: source.number,
      balanceKobo: source.balanceKobo,
    })),
    creditedKobo: 0,
    cascadedTo: [],
  };

  const now = ctx.now;
  invoice.carriedBalanceKobo = stillOwedKobo;
  invoice.totalKobo = newTotalKobo;
  invoice.carriedFrom = sources.map((source) => ({
    invoiceId: source._id,
    amountKobo: source.balanceKobo,
  }));

  for (const source of sources) {
    const movedKobo = source.balanceKobo;
    const carriedOutKobo =
      Math.max(0, source.carriedOutKobo ?? 0) + movedKobo;
    source.carriedOutKobo = carriedOutKobo;
    source.balanceKobo = invoiceBalanceKobo({
      totalKobo: source.totalKobo,
      amountPaidKobo: source.amountPaidKobo,
      carriedOutKobo,
    });
    source.status = nextInvoiceStatus({
      totalKobo: source.totalKobo,
      amountPaidKobo: source.amountPaidKobo,
      carriedOutKobo,
    });
    source.events.push({
      type: "carried",
      message: `Balance carried forward to ${invoice.number}`,
      amountKobo: movedKobo,
      createdAt: now,
    });
    await saveInvoiceForMigration(source, ctx);
  }

  const normalizeCtx: NormalizeContext = {
    ...ctx,
    now,
    visited: new Set(),
    cascadedTo: [],
    creditedKobo: { value: 0 },
  };
  await normalizeAfterTotalChange(invoice, normalizeCtx);

  result.creditedKobo = normalizeCtx.creditedKobo.value;
  result.cascadedTo = normalizeCtx.cascadedTo;
  return result;
};

export const reconcileLegacyCarriedInvoice = async (
  invoiceId: Types.ObjectId,
  options: { dryRun?: boolean } = {},
): Promise<ReconcileResult | null> => {
  const dryRun = options.dryRun ?? false;
  if (dryRun) {
    return reconcileLegacyCarriedInvoiceWithContext(invoiceId, {
      session: null,
      dryRun: true,
      overlay: new Map(),
      now: new Date(),
    });
  }
  return runInTransaction<ReconcileResult | null>((session) =>
    reconcileLegacyCarriedInvoiceWithContext(invoiceId, {
      session,
      dryRun: false,
      overlay: null,
      now: new Date(),
    }),
  );
};

export const runCarriedBalanceMigration = async (
  options: { dryRun?: boolean } = {},
): Promise<MigrationSummary> => {
  const dryRun = options.dryRun ?? false;
  const candidates = await invoiceModel
    .find({
      carriedBalanceKobo: { $gt: 0 },
      $or: [{ carriedFrom: { $exists: false } }, { carriedFrom: { $size: 0 } }],
    })
    .select("_id status")
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  const summary: MigrationSummary = {
    candidates: candidates.length,
    reconciled: 0,
    skipped: 0,
    closedSources: 0,
    creditedKobo: 0,
    results: [],
  };

  const overlay = dryRun ? new Map<string, IInvoice>() : null;
  const dryRunNow = new Date();
  for (const candidate of candidates) {
    if (SKIPPED_STATUSES.includes(candidate.status)) {
      summary.skipped += 1;
      continue;
    }
    const result = dryRun
      ? await reconcileLegacyCarriedInvoiceWithContext(candidate._id, {
          session: null,
          dryRun: true,
          overlay,
          now: dryRunNow,
        })
      : await runInTransaction<ReconcileResult | null>((session) =>
          reconcileLegacyCarriedInvoiceWithContext(candidate._id, {
            session,
            dryRun: false,
            overlay: null,
            now: new Date(),
          }),
        );
    if (!result) {
      summary.skipped += 1;
      continue;
    }
    summary.results.push(result);
    summary.reconciled += 1;
    summary.closedSources += result.sources.length;
    summary.creditedKobo += result.creditedKobo;
  }

  return summary;
};

const run = async () => {
  await mongoose.connect(env.MONGO_URI, { dbName: env.DB_NAME });
  const summary = await runCarriedBalanceMigration({ dryRun: dryRunFlag });

  logger.info(
    `${dryRunFlag ? "[dry-run] " : ""}${summary.candidates} legacy carried-balance invoice(s) found; ${summary.skipped} skipped`,
  );

  for (const result of summary.results) {
    logger.info(
      {
        invoice: result.number,
        previousCarriedKobo: result.previousCarriedKobo,
        stillOwedKobo: result.stillOwedKobo,
        newTotalKobo: result.newTotalKobo,
        creditedKobo: result.creditedKobo,
        cascadedTo: result.cascadedTo,
        sources: result.sources,
      },
      `${dryRunFlag ? "[dry-run] " : ""}Reconciled invoice ${result.number}`,
    );
  }

  logger.info(
    `${dryRunFlag ? "[dry-run] " : ""}Reconciled ${summary.reconciled} invoice(s), closed ${summary.closedSources} older bill(s), credited ${summary.creditedKobo} kobo to customers`,
  );
  await mongoose.disconnect();
};

const isDirectRun =
  process.argv[1] !== undefined &&
  (process.platform === "win32"
    ? fileURLToPath(import.meta.url).toLowerCase() ===
      resolve(process.argv[1]).toLowerCase()
    : fileURLToPath(import.meta.url) === resolve(process.argv[1]));

if (isDirectRun) {
  run().catch(async (error) => {
    logger.error({ err: error }, "Carried-balance migration failed");
    await mongoose.disconnect().catch(() => undefined);
    process.exitCode = 1;
  });
}
