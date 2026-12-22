import { Types } from "mongoose";
import logger from "../config/logger.js";
import customerModel from "../models/customer.model.js";
import productModel from "../models/product.model.js";
import {
  getVectorIndex,
  tenantVectorNamespace,
  type VectorRecord,
} from "../libs/ai/vector.js";

/**
 * Keeps the Upstash Vector index in step with the catalogue.
 *
 * The index is a rebuildable accelerator: every write here is best-effort and
 * never fails the business operation, and matching still works from MongoDB
 * when the index is unset, stale or down.
 */
export type CatalogueKind = "product" | "customer";

const BATCH_SIZE = 50;

const vectorId = (kind: CatalogueKind, id: string): string => `${kind}:${id}`;

/** What the embedding model sees. The entity id is never part of it. */
export const productIndexText = (product: {
  name: string;
  category: string;
  sellingUnit: string;
  variants?: Array<{ options?: Record<string, string> }>;
}): string => {
  const variantWords = (product.variants ?? []).flatMap((variant) =>
    Object.values(variant.options ?? {}),
  );
  return [product.name, product.category, product.sellingUnit, ...variantWords]
    .filter(Boolean)
    .join(" ")
    .trim();
};

export const customerIndexText = (customer: { name: string }): string =>
  customer.name.trim();

const chunks = <T>(rows: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let index = 0; index < rows.length; index += size) {
    out.push(rows.slice(index, index + size));
  }
  return out;
};

/**
 * Re-indexes one entity after a write, or removes it when it is archived,
 * deleted or inactive. Fire-and-forget from the caller's point of view: it
 * logs and returns instead of throwing.
 */
export const refreshCatalogueIndex = async ({
  tenantId,
  kind,
  id,
}: {
  tenantId: string;
  kind: CatalogueKind;
  id: string;
}): Promise<void> => {
  const vector = getVectorIndex();
  if (!vector || !Types.ObjectId.isValid(id)) return;
  const namespace = tenantVectorNamespace(tenantId);

  try {
    if (kind === "product") {
      const product = await productModel
        .findOne({
          _id: new Types.ObjectId(id),
          tenantId: new Types.ObjectId(tenantId),
          archivedAt: { $exists: false },
        })
        .select("name category sellingUnit variants.options")
        .lean();
      if (!product) {
        await vector.deleteIds(namespace, [vectorId(kind, id)]);
        return;
      }
      await vector.upsert(namespace, [
        {
          id: vectorId(kind, id),
          data: productIndexText(product),
          metadata: { kind, entityId: id },
        },
      ]);
      return;
    }

    const customer = await customerModel
      .findOne({
        _id: new Types.ObjectId(id),
        tenantId: new Types.ObjectId(tenantId),
        isActive: true,
      })
      .select("name")
      .lean();
    if (!customer) {
      await vector.deleteIds(namespace, [vectorId(kind, id)]);
      return;
    }
    await vector.upsert(namespace, [
      {
        id: vectorId(kind, id),
        data: customerIndexText(customer),
        metadata: { kind, entityId: id },
      },
    ]);
  } catch (error) {
    logger.warn(
      { err: error, tenantId, kind, id },
      "Catalogue index refresh skipped",
    );
  }
};

/**
 * Deletes a tenant's whole namespace. Called from account deletion, so it must
 * never throw: the business data deletion is the part that cannot be skipped.
 */
export const deleteTenantCatalogueIndex = async (
  tenantId: string,
): Promise<void> => {
  const vector = getVectorIndex();
  if (!vector) return;
  try {
    await vector.deleteNamespace(tenantVectorNamespace(tenantId));
  } catch (error) {
    logger.warn(
      { err: error, tenantId },
      "Catalogue vector namespace could not be deleted",
    );
  }
};

/**
 * Rebuilds a tenant's index from MongoDB (the backfill script). `reset` empties
 * the namespace first so archived rows cannot linger.
 */
export const reindexTenantCatalogue = async (
  tenantId: string,
  { dryRun = false, reset = false }: { dryRun?: boolean; reset?: boolean } = {},
): Promise<{ products: number; customers: number; indexed: number }> => {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const [products, customers] = await Promise.all([
    productModel
      .find({ tenantId: tenantObjectId, archivedAt: { $exists: false } })
      .select("name category sellingUnit variants.options")
      .lean(),
    customerModel
      .find({ tenantId: tenantObjectId, isActive: true })
      .select("name")
      .lean(),
  ]);

  if (dryRun) {
    return { products: products.length, customers: customers.length, indexed: 0 };
  }

  const vector = getVectorIndex();
  if (!vector) {
    throw new Error(
      "UPSTASH_VECTOR_REST_URL and UPSTASH_VECTOR_REST_TOKEN must be set to re-index.",
    );
  }
  const namespace = tenantVectorNamespace(tenantId);
  if (reset) await vector.deleteNamespace(namespace);

  const records: VectorRecord[] = [
    ...products.map((product) => ({
      id: vectorId("product", product._id.toString()),
      data: productIndexText(product),
      metadata: { kind: "product", entityId: product._id.toString() },
    })),
    ...customers.map((customer) => ({
      id: vectorId("customer", customer._id.toString()),
      data: customerIndexText(customer),
      metadata: { kind: "customer", entityId: customer._id.toString() },
    })),
  ];

  for (const batch of chunks(records, BATCH_SIZE)) {
    await vector.upsert(namespace, batch);
  }
  return {
    products: products.length,
    customers: customers.length,
    indexed: records.length,
  };
};
