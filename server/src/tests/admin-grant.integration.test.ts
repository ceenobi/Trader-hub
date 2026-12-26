import assert from "node:assert/strict";
import { Types } from "mongoose";
import { test } from "node:test";
import { connectTestDb } from "./test-db.js";

/**
 * `admin:grant` is the only way to create or promote platform staff. These
 * cases exercise the exported core against a real DB: no member accounts can
 * become staff, no demotion, no silent password resets, no audit secrets.
 */
test("admin grant: create, promote, refuse tenant members, and never demote or leak passwords", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { grantAdmin },
      { auth },
      { default: authUserModel },
      { default: memberModel },
      { default: AuditLog },
      { default: authSessionModel },
      { createTestActor },
    ] = await Promise.all([
      import("../scripts/admin-grant.js"),
      import("../config/auth.js"),
      import("../models/auth-user.model.js"),
      import("../models/member.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/auth-session.model.js"),
      import("./http-harness.js"),
    ]);

    await Promise.all([
      authUserModel.init(),
      memberModel.init(),
      AuditLog.init(),
    ]);

    // Invalid inputs are refused before any write.
    const badEmail = await grantAdmin({
      email: "not-an-email",
      name: "No One",
      role: "admin",
    });
    assert.equal(badEmail.action, "refuse");
    assert.match(badEmail.message, /valid email/i);
    assert.equal(badEmail.oneTimePassword, undefined);

    const badRole = await grantAdmin({
      email: "bad-role@example.com",
      name: "Bad Role",
      role: "owner" as never,
    });
    assert.equal(badRole.action, "refuse");
    assert.match(badRole.message, /admin or super_admin/i);
    assert.equal(await authUserModel.countDocuments({ email: "bad-role@example.com" }), 0);

    const missingName = await grantAdmin({
      email: "new-staff@example.com",
      role: "admin",
    });
    assert.equal(missingName.action, "refuse");
    assert.match(missingName.message, /name/i);
    assert.equal(await authUserModel.countDocuments({ email: "new-staff@example.com" }), 0);

    // Dry-run reports the plan without creating anything or generating a password.
    const dryRunCreate = await grantAdmin({
      email: "  NewStaff@Example.COM ",
      name: "New Staff",
      role: "admin",
      dryRun: true,
    });
    assert.equal(dryRunCreate.action, "create");
    assert.equal(dryRunCreate.email, "newstaff@example.com");
    assert.equal(dryRunCreate.oneTimePassword, undefined);
    assert.match(dryRunCreate.message, /Would create/);
    assert.equal(await authUserModel.countDocuments({ email: "newstaff@example.com" }), 0);
    assert.equal(
      await AuditLog.countDocuments({ action: "admin_granted" }),
      0,
    );

    // Create a brand-new staff account: verified, staff role, not onboarded,
    // no membership, one-time password shown once and never stored in audit.
    const created = await grantAdmin({
      email: "  NewStaff@Example.COM ",
      name: "New Staff",
      role: "admin",
    });
    assert.equal(created.action, "create");
    assert.equal(created.email, "newstaff@example.com");
    assert.equal(typeof created.oneTimePassword, "string");
    assert.ok((created.oneTimePassword ?? "").length >= 24);
    assert.match(created.message, /one-time password/i);

    const createdUser = await authUserModel
      .findOne({ email: "newstaff@example.com" })
      .lean();
    assert.ok(createdUser);
    assert.equal(createdUser.name, "New Staff");
    assert.equal(createdUser.role, "admin");
    assert.equal(createdUser.emailVerified, true);
    assert.equal(createdUser.isOnboarded, false);
    assert.equal(
      await memberModel.countDocuments({ userId: createdUser._id }),
      0,
    );

    const createAudit = await AuditLog.findOne({
      action: "admin_granted",
      targetId: createdUser._id.toString(),
    }).lean();
    assert.ok(createAudit);
    assert.equal(createAudit.actorId, null);
    assert.equal(createAudit.actorRole, "system");
    assert.equal(createAudit.targetType, "user");
    assert.deepEqual(createAudit.metadata, {
      role: "admin",
      outcome: "created",
    });
    const serializedCreateAudit = JSON.stringify(createAudit);
    assert.equal(serializedCreateAudit.includes(created.oneTimePassword!), false);
    assert.equal(serializedCreateAudit.includes("password"), false);

    // The generated password works for sign-in.
    const signInCreated = await auth.api.signInEmail({
      body: {
        email: "newstaff@example.com",
        password: created.oneTimePassword!,
      },
      asResponse: true,
    });
    assert.equal(signInCreated.ok, true);
    assert.equal((await signInCreated.json()).user.email, "newstaff@example.com");

    // Already at the requested role: unchanged, no new audit row, no password.
    const auditCountBeforeUnchanged = await AuditLog.countDocuments({
      action: "admin_granted",
    });
    const unchanged = await grantAdmin({
      email: "newstaff@example.com",
      name: "Ignored Name",
      role: "admin",
    });
    assert.equal(unchanged.action, "unchanged");
    assert.equal(unchanged.oneTimePassword, undefined);
    assert.equal(
      await AuditLog.countDocuments({ action: "admin_granted" }),
      auditCountBeforeUnchanged,
    );

    // Promoting an existing member-less account keeps its password, verifies
    // the email, and revokes all existing sessions.
    const existingEmail = "promote-me@example.com";
    const existingPassword = "ExistingPass123!";
    const signedUp = await auth.api.signUpEmail({
      body: { name: "Promote Me", email: existingEmail, password: existingPassword },
    });
    const existingId = signedUp.user.id;
    const signInExisting = await auth.api.signInEmail({
      body: { email: existingEmail, password: existingPassword },
      asResponse: true,
    });
    assert.equal(signInExisting.ok, true);
    assert.ok(
      (await authSessionModel.countDocuments({
        userId: new Types.ObjectId(existingId),
      })) >= 1,
    );

    const dryRunPromote = await grantAdmin({
      email: existingEmail,
      role: "super_admin",
      dryRun: true,
    });
    assert.equal(dryRunPromote.action, "promote");
    assert.equal(dryRunPromote.oneTimePassword, undefined);
    assert.match(dryRunPromote.message, /Would promote/);
    assert.equal(
      (await authUserModel.findById(existingId).lean())?.role,
      "user",
    );

    const promoted = await grantAdmin({
      email: existingEmail,
      role: "super_admin",
    });
    assert.equal(promoted.action, "promote");
    assert.equal(promoted.oneTimePassword, undefined);
    assert.match(promoted.message, /Password unchanged/i);

    const promotedUser = await authUserModel.findById(existingId).lean();
    assert.equal(promotedUser?.role, "super_admin");
    assert.equal(promotedUser?.emailVerified, true);
    assert.equal(promotedUser?.isOnboarded, false);
    assert.equal(
      await authSessionModel.countDocuments({
        userId: new Types.ObjectId(existingId),
      }),
      0,
      "existing sessions must be revoked when promoting",
    );

    const promoteAudit = await AuditLog.findOne({
      action: "admin_granted",
      targetId: existingId,
    }).lean();
    assert.ok(promoteAudit);
    assert.equal(promoteAudit.actorId, null);
    assert.equal(promoteAudit.actorRole, "system");
    assert.deepEqual(promoteAudit.metadata, {
      role: "super_admin",
      outcome: "promoted",
    });
    assert.equal(JSON.stringify(promoteAudit).includes(existingPassword), false);
    assert.equal(JSON.stringify(promoteAudit).includes("password"), false);

    // Password was not changed.
    const signInPromoted = await auth.api.signInEmail({
      body: { email: existingEmail, password: existingPassword },
      asResponse: true,
    });
    assert.equal(signInPromoted.ok, true);

    // The script will not demote a higher role.
    const auditCountBeforeDemote = await AuditLog.countDocuments({
      action: "admin_granted",
    });
    const demote = await grantAdmin({
      email: existingEmail,
      role: "admin",
    });
    assert.equal(demote.action, "refuse");
    assert.match(demote.message, /will not demote/i);
    assert.equal(
      (await authUserModel.findById(existingId).lean())?.role,
      "super_admin",
    );
    assert.equal(
      await AuditLog.countDocuments({ action: "admin_granted" }),
      auditCountBeforeDemote,
    );

    // Any business account (a member row, active or removed) must never be
    // promoted through this CLI.
    const trader = await createTestActor({ tenantName: "Member Shop" });
    const traderAuditBefore = await AuditLog.countDocuments({
      action: "admin_granted",
    });
    const refuseTrader = await grantAdmin({
      email: trader.email,
      role: "admin",
    });
    assert.equal(refuseTrader.action, "refuse");
    assert.match(refuseTrader.message, /must not be tenant members/i);
    const traderUser = await authUserModel.findById(trader.userId).lean();
    assert.equal(traderUser?.role, "user");
    assert.equal(
      await AuditLog.countDocuments({ action: "admin_granted" }),
      traderAuditBefore,
    );

    // A removed membership still disqualifies the account.
    const removedUser = await auth.api.signUpEmail({
      body: {
        name: "Removed Member",
        email: "removed-member@example.com",
        password: "RemovedPass123!",
      },
    });
    await memberModel.collection.insertOne({
      organizationId: new Types.ObjectId(),
      userId: new Types.ObjectId(removedUser.user.id),
      role: "staff",
      status: "removed",
      createdAt: new Date(),
    });
    const refuseRemoved = await grantAdmin({
      email: "removed-member@example.com",
      role: "admin",
    });
    assert.equal(refuseRemoved.action, "refuse");
    assert.match(refuseRemoved.message, /must not be tenant members/i);
    assert.equal(
      (await authUserModel.findById(removedUser.user.id).lean())?.role,
      "user",
    );
  } finally {
    await db.close();
  }
});
