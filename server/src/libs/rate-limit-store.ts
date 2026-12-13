import type {
  ClientRateLimitInfo,
  IncrementResponse,
  Options,
  Store,
} from "express-rate-limit";
import mongoose from "mongoose";
import logger from "../config/logger.js";

const COLLECTION = "ratelimits";

type RateLimitDocument = {
  _id: string;
  totalHits: number;
  resetAt: Date;
};

let indexPromise: Promise<unknown> | null = null;
let indexListenerAttached = false;

const createIndex = (): Promise<unknown> => {
  indexPromise = mongoose.connection
    .collection<RateLimitDocument>(COLLECTION)
    .createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error: unknown) => {
      indexPromise = null;
      logger.error({ err: error }, "Rate-limit store: failed to create index");
    });
  return indexPromise;
};

/**
 * Create the TTL index once the connection is ready.
 *
 * `rateLimit()` calls `store.init()` while the module is being imported, which
 * is before `connectToDB()` runs. The collection is not available at that
 * point, so wait for the `connected` event instead of relying on driver
 * buffering. Calling this again from `increment` covers a missed event.
 */
const ensureIndex = (): void => {
  if (indexPromise || indexListenerAttached) return;

  if (mongoose.connection.readyState === 1) {
    void createIndex();
    return;
  }

  indexListenerAttached = true;
  mongoose.connection.once("connected", () => {
    indexListenerAttached = false;
    void createIndex();
  });
};

/**
 * Shared rate-limit store backed by MongoDB.
 *
 * The default express-rate-limit store is per-process: with two instances the
 * effective limit doubles, and on serverless it can reset on every cold start.
 * Mongo is already a hard dependency, so this keeps limits consistent across
 * every instance without requiring Redis. Upstash Redis is preferred when
 * configured (see upstash-rate-limit-store.ts).
 */
export class MongoRateLimitStore implements Store {
  windowMs = 60_000;
  prefix: string;
  localKeys = false;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
    ensureIndex();
  }

  private key(key: string): string {
    return `${this.prefix}${key}`;
  }

  private collection() {
    return mongoose.connection.collection<RateLimitDocument>(COLLECTION);
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const document = await this.collection().findOne({ _id: this.key(key) });
    if (!document) return undefined;
    return { totalHits: document.totalHits, resetTime: document.resetAt };
  }

  async increment(key: string): Promise<IncrementResponse> {
    ensureIndex();

    const now = new Date();
    const resetTime = new Date(now.getTime() + this.windowMs);

    // A single atomic upsert. When the stored window has ended, the pipeline
    // starts a new count instead of extending the old one.
    const document = await this.collection().findOneAndUpdate(
      { _id: this.key(key) },
      [
        {
          $set: {
            totalHits: {
              $cond: [
                { $gt: ["$resetAt", now] },
                { $add: [{ $ifNull: ["$totalHits", 0] }, 1] },
                1,
              ],
            },
            resetAt: {
              $cond: [{ $gt: ["$resetAt", now] }, "$resetAt", resetTime],
            },
          },
        },
      ],
      { upsert: true, returnDocument: "after" },
    );

    return {
      totalHits: document?.totalHits ?? 1,
      resetTime: document?.resetAt ?? resetTime,
    };
  }

  async decrement(key: string): Promise<void> {
    await this.collection().updateOne(
      { _id: this.key(key) },
      { $inc: { totalHits: -1 } },
    );
  }

  async resetKey(key: string): Promise<void> {
    await this.collection().deleteOne({ _id: this.key(key) });
  }

  async resetAll(): Promise<void> {
    await this.collection().deleteMany({});
  }
}
