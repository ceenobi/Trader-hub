/**
 * Backfill location assignments for members and pending invitations created
 * before store-scoped team access existed.
 *
 * Existing managers and staff are assigned every active location so nobody
 * loses access unexpectedly; the owner can narrow assignments afterwards.
 * Owners are always unrestricted and are left untouched.
 *
 * Idempotent: only rows without a `storeIds` field are updated.
 *
 *   npm run migrate:member-store-scope
 *   npm run migrate:member-store-scope -- --dry-run
 */
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import invitationModel from "../models/invitation.model.js";
import memberModel from "../models/member.model.js";
import storeModel from "../models/store.model.js";

export const backfillMemberStoreScope = async ({
  dryRun = false,
}: {
  dryRun?: boolean;
} = {}): Promise<{ membersUpdated: number; invitesUpdated: number }> => {
  const tenantIds = await storeModel.distinct("tenantId");
  let membersUpdated = 0;
  let invitesUpdated = 0;

  for (const tenantId of tenantIds) {
    const stores = await storeModel
      .find({
        tenantId,
        archivedAt: { $exists: false },
      })
      .select("_id")
      .lean();
    const storeIds = stores.map((store) => store._id);

    const legacyMembers = await memberModel
      .find({
        organizationId: tenantId,
        role: { $ne: "owner" },
        status: "active",
        storeIds: { $exists: false },
      })
      .select("_id")
      .lean();

    if (storeIds.length === 0 && legacyMembers.length > 0) {
      logger.warn(
        { tenantId: tenantId.toString() },
        "Tenant has legacy members but no active locations; skipping.",
      );
    }

    if (storeIds.length > 0 && legacyMembers.length > 0) {
      logger.info(
        `${dryRun ? "[dry-run] " : ""}Assigning ${legacyMembers.length} member(s) in tenant ${tenantId.toString()} to ${storeIds.length} location(s).`,
      );
      if (!dryRun) {
        await memberModel.updateMany(
          { _id: { $in: legacyMembers.map((member) => member._id) } },
          { $set: { storeIds } },
        );
      }
      membersUpdated += legacyMembers.length;
    }

    const legacyInvites = await invitationModel
      .find({
        organizationId: tenantId,
        status: "pending",
        storeIds: { $exists: false },
      })
      .select("_id")
      .lean();

    if (storeIds.length > 0 && legacyInvites.length > 0) {
      logger.info(
        `${dryRun ? "[dry-run] " : ""}Assigning ${legacyInvites.length} pending invitation(s) in tenant ${tenantId.toString()} to ${storeIds.length} location(s).`,
      );
      if (!dryRun) {
        await invitationModel.updateMany(
          { _id: { $in: legacyInvites.map((invite) => invite._id) } },
          { $set: { storeIds } },
        );
      }
      invitesUpdated += legacyInvites.length;
    }
  }

  // Any member whose tenant no longer has stores stays legacy (all locations
  // fallback resolves to empty, matching the current no-store state).
  logger.info(
    `${dryRun ? "[dry-run] " : ""}Done. ${membersUpdated} member(s), ${invitesUpdated} pending invitation(s) updated.`,
  );

  return { membersUpdated, invitesUpdated };
};

const isDirectRun =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const dryRun = process.argv.includes("--dry-run");
  const run = async () => {
    await mongoose.connect(env.MONGO_URI, { dbName: env.DB_NAME });
    await backfillMemberStoreScope({ dryRun });
    await mongoose.disconnect();
  };

  run().catch(async (error) => {
    logger.error(error, "Member store-scope backfill failed");
    await mongoose.disconnect();
    process.exit(1);
  });
}
