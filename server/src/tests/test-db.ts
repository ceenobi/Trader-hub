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

/**
 * Waits for the Better Auth MongoDB adapter's own field-index builds to
 * finish.
 *
 * The adapter starts `createIndex` in the background (fire and forget) when the
 * auth context first initializes. On a fresh throwaway database those DDL
 * operations are catalog changes; running a sign-up transaction on the same
 * collection while they are in flight aborts with WriteConflict ("Unable to
 * write to collection '...user' due to catalog changes"), surfacing as Better
 * Auth's "Failed to create user". Touching the context first and then polling
 * until every expected field index exists makes the background work settle
 * before any test starts an auth transaction.
 */
export const initAuthIndexes = async (): Promise<void> => {
  const [{ auth }, { getSchema }] = await Promise.all([
    import("../config/auth.js"),
    import("better-auth/db"),
  ]);
  await auth.$context;

  const expected: Array<{
    collection: string;
    column: string;
    unique: boolean;
  }> = [];
  const schema = getSchema(auth.options);
  for (const [collection, table] of Object.entries(schema)) {
    if (table.disableMigrations) continue;
    const tableIndexes = table.indexes ?? [];
    for (const [fieldName, field] of Object.entries(table.fields)) {
      if (!field.unique && !field.index) continue;
      if (
        field.type === "json" ||
        field.type === "string[]" ||
        field.type === "number[]"
      ) {
        continue;
      }
      const column = field.fieldName || fieldName;
      if (column === "id") continue;
      const unique = field.unique === true;
      if (
        tableIndexes.some(
          (index) =>
            index.columns.length === 1 &&
            index.columns[0] === column &&
            (!unique || index.unique === true),
        )
      ) {
        continue;
      }
      expected.push({ collection, column, unique });
    }
  }

  const db = mongoose.connection.db;
  if (!db || expected.length === 0) return;

  const deadline = Date.now() + 30_000;
  for (;;) {
    const missing: string[] = [];
    for (const { collection, column, unique } of expected) {
      let indexes: Array<{
        key?: Record<string, unknown>;
        unique?: boolean;
      }> = [];
      try {
        indexes = await db.collection(collection).listIndexes().toArray();
      } catch (error) {
        if ((error as { code?: number }).code !== 26) throw error;
      }
      const ready = indexes.some((index) => {
        const keys = Object.keys(index.key ?? {});
        return (
          keys.length === 1 &&
          keys[0] === column &&
          index.key?.[column] === 1 &&
          (index.unique === true) === unique
        );
      });
      if (!ready) missing.push(`${collection}.${column}`);
    }
    if (missing.length === 0) return;
    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out waiting for Better Auth indexes: ${missing.join(", ")}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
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
  // Keep the beta gate off and Google credentials absent even when a
  // developer's .env sets them: keys.ts loads dotenv when NODE_ENV !==
  // production, but dotenv preserves keys that are already set to empty.
  process.env.BETA_AGREEMENT_VERSION = "";
  process.env.GOOGLE_CLIENT_ID = "";
  process.env.GOOGLE_CLIENT_SECRET = "";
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
