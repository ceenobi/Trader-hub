/**
 * Rebuilds the Upstash Vector index from MongoDB (the catalogue is the source
 * of truth; the index is a cache).
 *
 *   npm run reindex:vectors -- --dry-run          # counts only
 *   npm run reindex:vectors                      # all active tenants
 *   npm run reindex:vectors -- --tenant=<id>      # one business
 *   npm run reindex:vectors -- --reset            # empty each namespace first
 *
 * Needs UPSTASH_VECTOR_REST_URL / UPSTASH_VECTOR_REST_TOKEN, and an index
 * created with an embedding model (text in, text out).
 */
import { connectToDB } from "../config/database.js";
import { isVectorConfigured } from "../libs/ai/vector.js";
import tenantModel from "../models/tenant.model.js";
import { reindexTenantCatalogue } from "../services/catalogue-index.service.js";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const reset = args.includes("--reset");
const tenantArg = args
  .find((arg) => arg.startsWith("--tenant="))
  ?.split("=")[1];

const run = async (): Promise<void> => {
  await connectToDB();

  if (!dryRun && !isVectorConfigured()) {
    console.error(
      "UPSTASH_VECTOR_REST_URL and UPSTASH_VECTOR_REST_TOKEN must be set (or pass --dry-run).",
    );
    process.exit(1);
  }

  const tenants = tenantArg
    ? [{ _id: tenantArg }]
    : await tenantModel.find({ isActive: true }).select("_id").lean();

  let indexed = 0;
  for (const tenant of tenants) {
    const result = await reindexTenantCatalogue(tenant._id.toString(), {
      dryRun,
      reset,
    });
    indexed += result.indexed;
    console.log(
      `${dryRun ? "[dry-run] " : ""}tenant ${tenant._id.toString()}: ` +
        `${result.products} products, ${result.customers} customers, ` +
        `${result.indexed} vectors written`,
    );
  }

  console.log(`Done. ${indexed} vectors written.`);
  process.exit(0);
};

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
