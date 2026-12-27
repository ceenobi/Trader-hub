import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import {
  connectTestDb,
  initAuthIndexes,
  initTestModels,
} from "./test-db.js";

/**
 * Auth events are captured inside Better Auth's own hooks, so this test drives
 * the real endpoints rather than a stub. It answers the questions the code
 * cannot: does the after hook still run on a rejected sign-in, is the new
 * session visible in time, and is the actor known at sign-out (when the session
 * row is already gone)?
 */
test("sign-in, failed sign-in and sign-out each leave exactly one audit row", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [{ auth }, { default: AuditLog }, { default: memberModel }, { default: authUserModel }] =
      await Promise.all([
        import("../config/auth.js"),
        import("../models/audit-log.model.js"),
        import("../models/member.model.js"),
        import("../models/auth-user.model.js"),
      ]);

    // Mongoose creates collections and indexes for a model in the background
    // when it is first used. On a fresh database that can collide with Better
    // Auth's sign-up transaction, which writes the same collection - seen in CI
    // as a LockTimeout or catalog-change WriteConflict ("Failed to create
    // user") that passes on rerun. Wait for all registered models and Better
    // Auth's own field-index builds first.
    await initTestModels();
    await initAuthIndexes();

    const tenantId = new Types.ObjectId();
    const email = `audit-${new Types.ObjectId().toString()}@example.com`;
    const password = "StrongPass123!";

    const signUp = await auth.api.signUpEmail({
      body: { name: "Audit Owner", email, password },
    });
    const userId = signUp.user.id;

    // Every real user has a membership by the time they sign in (onboarding
    // creates the business), so give this one a tenant to attribute rows to.
    await memberModel.collection.insertOne({
      organizationId: tenantId,
      userId: new Types.ObjectId(userId),
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });

    const signIn = await auth.api.signInEmail({
      body: { email, password },
      asResponse: true,
      // Two hops, like a real deployment behind a proxy: the left entry could
      // be spoofed by the client, the right one was appended by our proxy.
      headers: new Headers({
        // Vendor edge headers are ignored: off that edge they are just another
        // client-supplied value, so they must not decide the recorded address.
        "cf-connecting-ip": "198.51.100.7",
        "x-forwarded-for": "203.0.113.9, 10.9.8.7",
        "user-agent": "audit-test-agent",
      }),
    });
    assert.ok(signIn.ok, "sign-in should succeed");

    const signInRows = await AuditLog.find({ action: "signin" }).lean();
    assert.equal(signInRows.length, 1, "exactly one sign-in row");
    assert.equal(signInRows[0].actorId?.toString(), userId);
    assert.equal(signInRows[0].tenantId?.toString(), tenantId.toString());
    assert.equal(signInRows[0].actorRole, "owner");
    assert.equal(signInRows[0].ip, "10.9.8.7");
    assert.equal(signInRows[0].userAgent, "audit-test-agent");

    // The same email with the wrong password: recorded, and deliberately
    // without the address that was typed.
    await assert.rejects(
      auth.api.signInEmail({
        body: { email, password: "WrongPass123!" },
      }),
    );

    const failedRows = await AuditLog.find({ action: "signin_failed" }).lean();
    assert.equal(failedRows.length, 1, "exactly one failed sign-in row");
    assert.equal(failedRows[0].actorId, null);
    assert.equal(failedRows[0].actorRole, "anonymous");
    assert.equal(failedRows[0].tenantId, null);
    assert.equal(
      JSON.stringify(failedRows[0]).includes(email),
      false,
      "a failed attempt must not store the address that was typed",
    );

    // Sign-out deletes the session before the after hook runs; the actor has to
    // have been captured in the before hook or the row is anonymous.
    // getSetCookie, not get("set-cookie"): a sign-in sets several cookies and
    // the joined header differs between Node versions.
    const cookie = signIn.headers
      .getSetCookie()
      .find((entry) => entry.includes("session_token"));
    assert.ok(cookie, "sign-in should set a session cookie");
    const token = cookie.split(";")[0];

    await auth.api.signOut({
      headers: new Headers({ cookie: token }),
    });

    const signOutRows = await AuditLog.find({ action: "signout" }).lean();
    assert.equal(signOutRows.length, 1, "exactly one sign-out row");
    assert.equal(signOutRows[0].actorId?.toString(), userId);
    assert.equal(signOutRows[0].tenantId?.toString(), tenantId.toString());

    // A read endpoint must not write anything.
    const before = await AuditLog.countDocuments();
    await auth.api.getSession({ headers: new Headers({ cookie: token }) });
    assert.equal(await AuditLog.countDocuments(), before);
  } finally {
    await db.close();
  }
});
