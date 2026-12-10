/**
 * Backfill multi-tenant ownership.
 *
 * Run this once before starting the updated API against an existing database:
 *   npm run migrate:tenants
 *
 * The migration is idempotent: users without a tenant get one, and stores,
 * products, subscriptions, and payments are linked to the tenant of their
 * owning user. Old unique indexes on subscriptions/payments are removed so a
 * tenant can have one subscription and one pending checkout.
 */
import mongoose, { Types } from "mongoose";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import tenantModel from "../models/tenant.model.js";
import tenantInviteModel from "../models/tenant-invite.model.js";
import userModel from "../models/user.model.js";
import storeModel from "../models/store.model.js";
import productModel from "../models/product.model.js";
import subscriptionModel from "../models/subscription.model.js";
import subscriptionPaymentModel from "../models/subscription-payment.model.js";

type RawDocument = Record<string, unknown> & { _id: Types.ObjectId };

const toObjectId = (value: unknown): Types.ObjectId | null => {
  if (value instanceof Types.ObjectId) return value;
  if (typeof value === "string" && Types.ObjectId.isValid(value)) {
    return new Types.ObjectId(value);
  }
  return null;
};

const dropIndexByKey = async (
  collectionName: string,
  key: Record<string, number>,
) => {
  const collection = mongoose.connection.collection(collectionName);
  const indexes = await collection.indexes();
  const match = indexes.find(
    (index) =>
      JSON.stringify(index.key) === JSON.stringify(key) && index.name,
  );
  if (!match?.name || match.name === "_id_") return;

  try {
    await collection.dropIndex(match.name);
    logger.info(
      { collection: collectionName, index: match.name },
      "Dropped legacy index",
    );
  } catch (error) {
    logger.warn(
      { collection: collectionName, index: match.name, err: error },
      "Could not drop legacy index (it may already be gone)",
    );
  }
};

const ensureTenantForUser = async (
  user: RawDocument,
  fallbackName: string,
): Promise<Types.ObjectId> => {
  const tenants = mongoose.connection.collection("tenants");
  let tenantId = toObjectId(user.tenantId);

  if (tenantId) {
    const existingTenant = await tenants.findOne({ _id: tenantId });
    if (existingTenant) return tenantId;

    // The stored id points at a tenant that no longer exists. Reuse the id so
    // any documents already pointing at it stay connected.
    const now = new Date();
    await tenants.insertOne({
      _id: tenantId,
      name: fallbackName,
      owner: user._id,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    return tenantId;
  }

  tenantId = new Types.ObjectId();
  const now = new Date();
  await tenants.insertOne({
    _id: tenantId,
    name: fallbackName,
    owner: user._id,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });
  return tenantId;
};

const run = async () => {
  logger.info("Starting tenant backfill");
  await mongoose.connect(env.MONGO_URI, { dbName: env.DB_NAME });

  const users = mongoose.connection.collection<RawDocument>("users");
  const stores = mongoose.connection.collection<RawDocument>("stores");
  const products = mongoose.connection.collection<RawDocument>("products");
  const tenants = mongoose.connection.collection("tenants");

  const allUsers = await users.find({}).toArray();
  let tenantsCreated = 0;

  for (const user of allUsers) {
    if (!user.tenantId) tenantsCreated += 1;

    const firstStore = await stores.findOne(
      { owner: user._id },
      { sort: { createdAt: 1 } },
    );
    const fallbackName =
      (typeof firstStore?.businessName === "string" &&
        firstStore.businessName) ||
      `${String(user.name ?? "My")}'s business`;

    const tenantId = await ensureTenantForUser(user, fallbackName);
    const tenant = await tenants.findOne({ _id: tenantId });
    const tenantRole =
      tenant?.owner?.toString() === user._id.toString() ? "owner" : "staff";

    const hasStringTenant = typeof user.tenantId === "string";
    if (!user.tenantId || hasStringTenant || !user.tenantRole) {
      await users.updateOne(
        { _id: user._id },
        {
          $set: {
            tenantId,
            tenantRole: user.tenantRole ?? tenantRole,
            membershipStatus: user.membershipStatus ?? "active",
          },
        },
      );
    }
  }

  const allStores = await stores.find({}).toArray();
  let storesLinked = 0;
  for (const store of allStores) {
    if (store.tenantId && store.tenantId instanceof Types.ObjectId) continue;

    let tenantId = toObjectId(store.tenantId);
    if (!tenantId) {
      const ownerId = toObjectId(store.owner);
      const owner = ownerId ? await users.findOne({ _id: ownerId }) : null;
      tenantId = toObjectId(owner?.tenantId);
    }
    if (!tenantId) {
      logger.warn(
        { storeId: store._id },
        "Skipping store without a resolvable tenant",
      );
      continue;
    }
    await stores.updateOne({ _id: store._id }, { $set: { tenantId } });
    storesLinked += 1;
  }

  const allProducts = await products.find({}).toArray();
  let productsLinked = 0;
  for (const product of allProducts) {
    if (product.tenantId && product.tenantId instanceof Types.ObjectId) {
      continue;
    }

    let tenantId = toObjectId(product.tenantId);
    if (!tenantId) {
      const storeId = toObjectId(product.storeId);
      const store = storeId ? await stores.findOne({ _id: storeId }) : null;
      tenantId = toObjectId(store?.tenantId);
    }
    if (!tenantId) {
      logger.warn(
        { productId: product._id },
        "Skipping product without a resolvable tenant",
      );
      continue;
    }
    await products.updateOne({ _id: product._id }, { $set: { tenantId } });
    productsLinked += 1;
  }

  const subscriptions = mongoose.connection.collection<RawDocument>(
    "subscriptions",
  );
  const allSubscriptions = await subscriptions.find({}).toArray();
  let subscriptionsLinked = 0;
  for (const subscription of allSubscriptions) {
    if (
      subscription.tenant &&
      subscription.tenant instanceof Types.ObjectId
    ) {
      continue;
    }

    let tenantId = toObjectId(subscription.tenant);
    if (!tenantId && subscription.user) {
      const ownerId = toObjectId(subscription.user);
      const owner = ownerId ? await users.findOne({ _id: ownerId }) : null;
      tenantId = toObjectId(owner?.tenantId);
    }
    if (!tenantId) {
      logger.warn(
        { subscriptionId: subscription._id },
        "Skipping subscription without a resolvable tenant",
      );
      continue;
    }

    await subscriptions.updateOne(
      { _id: subscription._id },
      { $set: { tenant: tenantId }, $unset: { user: "" } },
    );
    subscriptionsLinked += 1;
  }

  const payments = mongoose.connection.collection<RawDocument>(
    "subscriptionpayments",
  );
  const allPayments = await payments.find({}).toArray();
  let paymentsLinked = 0;
  for (const payment of allPayments) {
    if (payment.tenant && payment.tenant instanceof Types.ObjectId) continue;

    let tenantId = toObjectId(payment.tenant);
    if (!tenantId && payment.user) {
      const ownerId = toObjectId(payment.user);
      const owner = ownerId ? await users.findOne({ _id: ownerId }) : null;
      tenantId = toObjectId(owner?.tenantId);
    }
    if (!tenantId) {
      logger.warn(
        { paymentId: payment._id },
        "Skipping payment without a resolvable tenant",
      );
      continue;
    }

    await payments.updateOne(
      { _id: payment._id },
      { $set: { tenant: tenantId } },
    );
    paymentsLinked += 1;
  }

  // Legacy unique indexes are one-per-user. They must go before the new
  // one-per-tenant indexes are built.
  await dropIndexByKey("subscriptions", { user: 1 });
  await dropIndexByKey("subscriptionpayments", { user: 1 });

  await Promise.all([
    tenantModel.syncIndexes(),
    tenantInviteModel.syncIndexes(),
    userModel.syncIndexes(),
    storeModel.syncIndexes(),
    productModel.syncIndexes(),
    subscriptionModel.syncIndexes(),
    subscriptionPaymentModel.syncIndexes(),
  ]);

  logger.info(
    {
      users: allUsers.length,
      tenantsCreated,
      storesLinked,
      productsLinked,
      subscriptionsLinked,
      paymentsLinked,
    },
    "Tenant backfill complete",
  );

  await mongoose.disconnect();
};

run().catch(async (error) => {
  logger.error({ err: error }, "Tenant backfill failed");
  await mongoose.disconnect().catch(() => undefined);
  process.exitCode = 1;
});
