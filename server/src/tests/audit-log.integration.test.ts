import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * The audit trail is only worth having if it cannot leak across tenants and
 * cannot fail the action it records. Both properties are asserted here against
 * a real database, because they depend on Mongo filters and indexes.
 */
test("audit rows stay inside their tenant, resolve the actor, and never throw", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [{ recordAudit, listTenantAudit }, { default: AuditLog }, { default: authUserModel }] =
      await Promise.all([
        import("../services/audit.service.js"),
        import("../models/audit-log.model.js"),
        import("../models/auth-user.model.js"),
      ]);

    const tenantA = new Types.ObjectId();
    const tenantB = new Types.ObjectId();
    const actorId = new Types.ObjectId();

    await authUserModel.collection.insertOne({
      _id: actorId,
      name: "Ada Obi",
      email: "ada@example.com",
    });

    await recordAudit({
      tenantId: tenantA.toString(),
      actorId: actorId.toString(),
      actorRole: "owner",
      action: "member_role_changed",
      targetType: "user",
      targetId: actorId.toString(),
      summary: "Changed Ife's role from staff to manager",
      metadata: { from: "staff", to: "manager" },
      ip: "102.89.1.1",
      userAgent: "Mozilla/5.0",
    });
    await recordAudit({
      tenantId: tenantA.toString(),
      actorId: actorId.toString(),
      actorRole: "owner",
      action: "signin",
      summary: "Signed in",
    });
    await recordAudit({
      tenantId: tenantB.toString(),
      actorId: actorId.toString(),
      actorRole: "owner",
      action: "signin",
      summary: "Signed in to another business",
    });

    const page = await listTenantAudit(tenantA.toString(), { page: 1, limit: 20 });
    assert.equal(page.total, 2);
    assert.equal(page.items.length, 2);
    assert.ok(
      page.items.every((item) => item.summary !== "Signed in to another business"),
      "a tenant read another tenant's rows",
    );
    // Newest first.
    assert.equal(page.items[0].action, "signin");
    assert.equal(page.items[0].actor?.name, "Ada Obi");
    assert.deepEqual(page.items[1].metadata, { from: "staff", to: "manager" });
    assert.equal(page.items[1].ip, "102.89.1.1");

    // Group filter narrows without widening scope.
    const accessOnly = await listTenantAudit(tenantA.toString(), {
      group: "access",
      page: 1,
      limit: 20,
    });
    assert.equal(accessOnly.total, 1);
    assert.equal(accessOnly.items[0].action, "member_role_changed");

    // An inverted range describes nothing and must not fall back to "all".
    const inverted = await listTenantAudit(tenantA.toString(), {
      from: new Date("2026-02-01T00:00:00Z"),
      to: new Date("2026-01-01T00:00:00Z"),
      page: 1,
      limit: 20,
    });
    assert.equal(inverted.total, 0);
    assert.deepEqual(inverted.items, []);

    // Records a row even when the actor was deleted since.
    await AuditLog.create({
      tenantId: tenantA,
      actorId: new Types.ObjectId(),
      actorRole: "staff",
      action: "product_price_changed",
      summary: "Changed the price of Rice",
    });
    const withDepartedActor = await listTenantAudit(tenantA.toString(), {
      action: "product_price_changed",
      page: 1,
      limit: 20,
    });
    assert.equal(withDepartedActor.items[0].actor?.name, "Former team member");

    // The recorder must swallow a bad id rather than fail the caller.
    await recordAudit({
      tenantId: "not-an-object-id",
      actorRole: "owner",
      action: "signin",
      summary: "Should never be stored",
    });
    assert.equal(await AuditLog.countDocuments({ summary: "Should never be stored" }), 0);
  } finally {
    await db.close();
  }
});
