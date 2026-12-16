import mongoose, { type ClientSession } from "mongoose";
import logger from "../config/logger.js";

/**
 * Runs a group of database writes as one MongoDB transaction.
 *
 * Money movements touch several documents (payment + invoices + customer
 * credit), so a crash or a failed step must never leave half of the movement
 * behind. Transactions need a replica set (production Atlas and CI both are);
 * a local standalone `mongod` cannot do them, so it falls back to running the
 * work directly and warns once instead of breaking local development.
 *
 * IMPORTANT: `work` may run more than once (the driver retries on transient
 * write conflicts). Keep emails, notifications, audit rows, cache bumps and
 * workflow calls OUTSIDE it, and make sure every read inside uses `session`
 * so a retry sees the state the previous attempt left behind.
 */
let cachedSupport: boolean | null = null;
let warnedStandalone = false;

export const transactionsSupported = async (): Promise<boolean> => {
  if (cachedSupport !== null) return cachedSupport;
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    cachedSupport = Boolean(hello.setName || hello.msg === "isdbgrid");
  } catch (error) {
    logger.warn({ err: error }, "Could not check MongoDB transaction support");
    return false;
  }
  return cachedSupport;
};

/** Only for tests that swap connections. */
export const resetTransactionSupportCache = (): void => {
  cachedSupport = null;
  warnedStandalone = false;
};

export const runInTransaction = async <T>(
  work: (session: ClientSession | null) => Promise<T>,
): Promise<T> => {
  if (!(await transactionsSupported())) {
    if (!warnedStandalone) {
      warnedStandalone = true;
      logger.warn(
        "MongoDB does not support transactions (standalone server); money writes will run without them.",
      );
    }
    return work(null);
  }

  const session = await mongoose.startSession();
  try {
    let result: T | undefined;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result as T;
  } finally {
    await session.endSession();
  }
};

/** Spread into write options: passes `{ session }` only when there is one. */
export const txOptions = (
  session: ClientSession | null | undefined,
): { session?: ClientSession } => (session ? { session } : {});
