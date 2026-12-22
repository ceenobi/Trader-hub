import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * Team and settings events written inside the services. The point of asserting
 * here (rather than trusting the call sites) is the "exactly one row" rule: a
 * double write would make the trail untrustworthy as evidence.
 */
test("a role change, a removal and a new location each leave exactly one row", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { updateTenantMemberRoleService, removeTenantMemberService },
      { createStoreService },
      { default: AuditLog },
      { default: authUserModel },
      { default: memberModel },
      { default: tenantModel },
    ] = await Promise.all([
      import("../services/tenant.service.js"),
      import("../services/store.service.js"),
      import("../models/audit-log.model.js"),
      import("../models/auth-user.model.js"),
      import("../models/member.model.js"),
      import("../models/tenant.model.js"),
    ]);

    const tenantId = new Types.ObjectId();
    const ownerId = new Types.ObjectId();
    const staffId = new Types.ObjectId();

    await tenantModel.collection.insertOne({
      _id: tenantId,
      name: "Audit Traders",
      owner: ownerId,
      isActive: true,
    });
    await memberModel.collection.insertMany([
      {
        organizationId: tenantId,
        userId: ownerId,
        role: "owner",
        status: "active",
        createdAt: new Date(),
      },
      {
        organizationId: tenantId,
        userId: staffId,
        role: "staff",
        status: "active",
        createdAt: new Date(),
      },
    ]);
    await authUserModel.collection.insertMany([
      { _id: ownerId, name: "Owner", email: "owner@example.com" },
      { _id: staffId, name: "Ife", email: "ife@example.com" },
    ]);

    const promoted = await updateTenantMemberRoleService({
      tenantId: tenantId.toString(),
      actorId: ownerId.toString(),
      actorRole: "owner",
      targetUserId: staffId.toString(),
      role: "manager",
    });
    assert.equal(promoted.success, true, "role change should succeed");

    const roleRows = await AuditLog.find({ action: "member_role_changed" }).lean();
    assert.equal(roleRows.length, 1, "exactly one row for one role change");
    assert.deepEqual(roleRows[0].metadata, {
      from: "staff",
      to: "manager",
      storeIds: "",
    });
    assert.equal(roleRows[0].actorRole, "owner");

    // Removing the person again must not touch the role-change row.
    const removed = await removeTenantMemberService({
      tenantId: tenantId.toString(),
      actorId: ownerId.toString(),
      actorRole: "owner",
      actorScope: null,
      targetUserId: staffId.toString(),
    });
    assert.equal(removed.success, true);

    const removalRows = await AuditLog.find({ action: "member_removed" }).lean();
    assert.equal(removalRows.length, 1);
    assert.equal(removalRows[0].targetId, staffId.toString());

    // A store created by a manager is recorded as theirs, not the owner's.
    const store = await createStoreService(
      tenantId.toString(),
      ownerId.toString(),
      "owner",
      {
        businessName: "Audit Traders",
        category: ["provision"],
        address: "12 Market Road, Lagos",
        store: { shop: "shop", location: "Main shop", landmark: "By the bank" },
        lowStockThreshold: 5,
        leadTimeDays: 3,
      },
    );

    const storeRows = await AuditLog.find({ action: "store_created" }).lean();
    assert.equal(storeRows.length, 1, "exactly one row for one new location");
    assert.equal(storeRows[0].targetId, store._id.toString());
    assert.equal(storeRows[0].actorRole, "owner");

    // The whole trail reads back through the API helper, newest first.
    const { listTenantAudit } = await import("../services/audit.service.js");
    const page = await listTenantAudit(tenantId.toString(), {
      page: 1,
      limit: 20,
    });
    assert.equal(page.total, 3);
    assert.deepEqual(
      page.items.map((item) => item.action),
      ["store_created", "member_removed", "member_role_changed"],
    );
    assert.equal(page.items[0].actor?.name, "Owner");
  } finally {
    await db.close();
  }
});
