import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

/**
 * Connects to a real MongoDB for integration tests.
 *
 * Returns null - so the caller can skip - unless TEST_MONGO_URI is set. Each
 * run uses its own throwaway database name and drops it afterwards, so it can
 * never touch real data. In CI this points at a disposable `mongo` service
 * container; locally you can point it at any test database.
 *
 * Must be called before importing anything that reads `config/keys` (it caches
 * env at import): the test files import models and services dynamically.
 */
export const connectTestDb = async (): Promise<{
  dbName: string;
  close: () => Promise<void>;
} | null> => {
  const uri = process.env.TEST_MONGO_URI;
  if (!uri) return null;

  const dbName = `ownashop_test_${randomUUID().slice(0, 8)}`;
  process.env.MONGO_URI = uri;
  process.env.DB_NAME = dbName;
  process.env.NODE_ENV = "test";
  // Keep cache invalidation off any real Redis.
  process.env.UPSTASH_REDIS_REST_URL = "";
  process.env.UPSTASH_REDIS_REST_TOKEN = "";

  await mongoose.connect(uri, { dbName });

  return {
    dbName,
    close: async () => {
      // Clean up, but never let a stuck drop keep the test process alive: the
      // database name is unique per run, so nothing is ever reused. A fresh
      // timer per step - a shared one would already be resolved by the second.
      const withTimeout = async <T,>(work: Promise<T>, ms = 5_000) => {
        await Promise.race([
          work,
          new Promise((resolve) => setTimeout(resolve, ms)),
        ]);
      };
      await withTimeout(mongoose.connection.dropDatabase().catch(() => undefined));
      await withTimeout(mongoose.disconnect());
    },
  };
};
