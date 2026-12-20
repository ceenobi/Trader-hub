/**
 * Normalize legacy `user` and `invitation` emails to trimmed lowercase.
 *
 * Accounts created before email normalization may hold mixed-case addresses,
 * which can no longer sign in or match invitations because lookups lowercase
 * the identifier. This backfill is idempotent; duplicates that differ only by
 * case are reported for manual resolution and left untouched so two accounts
 * are never silently merged.
 *
 * Run once against an existing database:
 *   npm run migrate:normalize-emails
 *   npm run migrate:normalize-emails -- --dry-run
 */
import mongoose from "mongoose";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import authUserModel from "../models/auth-user.model.js";
import invitationModel from "../models/invitation.model.js";
import {
  normalizeEmail,
  planEmailNormalization,
} from "../libs/email-normalize.js";

const dryRun = process.argv.includes("--dry-run");

const run = async () => {
  await mongoose.connect(env.MONGO_URI, { dbName: env.DB_NAME });

  const users = await authUserModel.find({}).select("email").lean();
  const plan = planEmailNormalization(
    users.map((user) => ({
      id: user._id.toString(),
      email: user.email,
    })),
  );

  logger.info(
    `${dryRun ? "[dry-run] " : ""}${plan.updates.length} user email(s) to normalize, ${plan.unchanged} already normalized, ${plan.conflicts.length} conflict(s).`,
  );

  for (const conflict of plan.conflicts) {
    logger.warn(
      { userId: conflict.id, existingUserId: conflict.existingId },
      `Email conflict: "${conflict.from}" would become "${conflict.to}", which is already used by user ${conflict.existingId}. Resolve manually.`,
    );
  }

  if (!dryRun) {
    for (const update of plan.updates) {
      await authUserModel.updateOne(
        { _id: update.id },
        { $set: { email: update.to } },
      );
    }
  }

  const invitations = await invitationModel.find({}).select("email").lean();
  const invitationUpdates = invitations.filter(
    (invite) => invite.email !== normalizeEmail(invite.email),
  );
  logger.info(
    `${dryRun ? "[dry-run] " : ""}${invitationUpdates.length} invitation email(s) to normalize.`,
  );
  if (!dryRun) {
    for (const invite of invitationUpdates) {
      await invitationModel.updateOne(
        { _id: invite._id },
        { $set: { email: normalizeEmail(invite.email) } },
      );
    }
  }

  await mongoose.disconnect();
};

run().catch(async (error) => {
  logger.error(error, "Email normalization migration failed");
  await mongoose.disconnect();
  process.exit(1);
});
