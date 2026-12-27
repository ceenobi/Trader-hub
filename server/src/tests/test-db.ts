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
/**
 * Waits for every Mongoose model registered in this process to finish its
 * initial collection and index builds.
 *
 * Better Auth wraps sign-up and session creation in a transaction. On a fresh
 * throwaway database, any model still creating a collection or index in the
 * background can trigger a catalog-change WriteConflict that aborts the auth
 * transaction ("Failed to create user"). Call this after dynamic model imports
 * and before any auth transaction, and again before serving app requests.
 */
export const initTestModels = async (): Promise<void> => {
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.init()),
  );
};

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
  // Keep cache invalidation and workflow calls off the network in tests.
  process.env.UPSTASH_REDIS_REST_URL = "";
  process.env.UPSTASH_REDIS_REST_TOKEN = "";
  process.env.QSTASH_DEV = "";
  process.env.QSTASH_TOKEN = "";
  process.env.POSTHOG_KEY = "";
  // A dummy Brevo key, so a test that queues an email can never send a real
  // one through a developer's .env credentials.
  process.env.BREVO_API_KEY = "test-brevo-key";

  await mongoose.connect(uri, { dbName });

  return {
    dbName,
    close: async () => {
      // Clean up, but never let a stuck drop keep the test process alive: the
      // database name is unique per run, so nothing is ever reused. A fresh
      // timer per step - a shared one would already be resolved by the second.
      const withTimeout = async <T,>(work: Promise<T>, ms: number) => {
        await Promise.race([
          work,
          new Promise((resolve) => setTimeout(resolve, ms)),
        ]);
      };

      // Drop the collections, not the database. An Atlas application user is
      // usually denied `dropDatabase`, and the rejection was being swallowed -
      // so every run left a database behind until the cluster hit its
      // 500-collection limit and every integration test failed with
      // "cannot create a new collection". Dropping each collection is allowed;
      // once the last one goes, the database disappears too.
      const dropCollections = async () => {
        const db = mongoose.connection.db;
        if (!db) return;
        const collections = await db.listCollections().toArray();
        await Promise.all(
          collections.map((collection) =>
            db.dropCollection(collection.name).catch(() => undefined),
          ),
        );
      };

      await withTimeout(dropCollections().catch(() => undefined), 30_000);
      await withTimeout(mongoose.disconnect(), 5_000);
    },
  };
};
