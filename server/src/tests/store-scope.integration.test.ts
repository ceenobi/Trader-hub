import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

const baseStore = async (
  tenantId: Types.ObjectId,
  owner: Types.ObjectId,
  name = "Main Shop",
  isDefault = true,
) => {
  const { default: storeModel } = await import("../models/store.model.js");
  return storeModel.create({
    tenantId,
    owner,
    businessName: "Test Business",
    category: ["fabrics"],
    address: "12 Balogun Street, Lagos",
    store: { shop: "shop", location: name, landmark: "Near market" },
    lowStockThreshold: 10,
    leadTimeDays: 7,
    isDefault,
  });
};

/**
 * Store-scoped team access end to end: invite and member rules, the legacy
 * backfill, and the per-location enforcement of reads and writes. One database
 * and one process for the whole file, like the other integration suites.
 */
test("store-scoped team access", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    await t.test(
      "team and invitation rules follow a member's location scope",
      async () => {
        const [
          fixtures,
          memberModule,
          storeModule,
          invitationModule,
          inviteService,
          tenantService,
          utils,
        ] = await Promise.all([
          import("./fixtures.js"),
          import("../models/member.model.js"),
          import("../models/store.model.js"),
          import("../models/invitation.model.js"),
          import("../services/invite.service.js"),
          import("../services/tenant.service.js"),
          import("../libs/utils.js"),
        ]);
        const memberModel = memberModule.default;
        const storeModel = storeModule.default;

        const owner = await fixtures.makeUser({ name: "Scope Owner" });
        const managerUser = await fixtures.makeUser({ name: "Scoped Manager" });
        const staffA = await fixtures.makeUser({ name: "Staff A" });
        const staffB = await fixtures.makeUser({ name: "Staff B" });
        const tenant = await fixtures.makeTenant({
          owner: owner._id,
          name: "Scope Traders",
        });
        const storeA = await baseStore(tenant._id, owner._id, "Main Shop");
        const storeB = await baseStore(
          tenant._id,
          owner._id,
          "Warehouse",
          false,
        );
        const archivedStore = await baseStore(
          tenant._id,
          owner._id,
          "Closed Shop",
          false,
        );
        await storeModel.updateOne(
          { _id: archivedStore._id },
          { $set: { archivedAt: new Date() } },
        );
        const otherTenant = await fixtures.makeTenant({
          owner: managerUser._id,
        });
        const foreignStore = await baseStore(
          otherTenant._id,
          managerUser._id,
          "Foreign Shop",
        );

        await memberModel.create({
          organizationId: tenant._id,
          userId: owner._id,
          role: "owner",
          status: "active",
        });
        await memberModel.create({
          organizationId: tenant._id,
          userId: managerUser._id,
          role: "manager",
          status: "active",
          storeIds: [storeA._id],
        });
        await memberModel.create({
          organizationId: tenant._id,
          userId: staffA._id,
          role: "staff",
          status: "active",
          storeIds: [storeA._id],
        });
        await memberModel.create({
          organizationId: tenant._id,
          userId: staffB._id,
          role: "staff",
          status: "active",
          storeIds: [storeB._id],
        });

        const tenantId = tenant._id.toString();
        const storeAId = storeA._id.toString();
        const storeBId = storeB._id.toString();

        const invite = (
          overrides: Partial<
            Parameters<typeof inviteService.createTenantInviteService>[0]
          >,
        ) =>
          inviteService.createTenantInviteService({
            tenantId,
            invitedById: owner._id.toString(),
            actorRole: "owner",
            actorScope: null,
            email: "invitee@example.com",
            role: "staff",
            storeIds: [storeAId],
            ...overrides,
          });

        // Location selection is validated: at least one, tenant-owned, active.
        const emptySelection = await invite({ storeIds: [] });
        assert.equal(emptySelection.success, false);
        if (!emptySelection.success) assert.equal(emptySelection.status, 400);

        const foreignSelection = await invite({
          storeIds: [foreignStore._id.toString()],
        });
        assert.equal(foreignSelection.success, false);
        if (!foreignSelection.success) {
          assert.equal(foreignSelection.status, 400);
        }

        const archivedSelection = await invite({
          storeIds: [archivedStore._id.toString()],
        });
        assert.equal(archivedSelection.success, false);
        if (!archivedSelection.success) {
          assert.equal(archivedSelection.status, 400);
        }

        // A scoped manager can only hand out their own locations and only
        // invite staff; the owner alone invites managers.
        const managerOutsideScope = await invite({
          invitedById: managerUser._id.toString(),
          actorRole: "manager",
          actorScope: [storeAId],
          storeIds: [storeBId],
          email: "staff-b@example.com",
        });
        assert.equal(managerOutsideScope.success, false);
        if (!managerOutsideScope.success) {
          assert.equal(managerOutsideScope.status, 403);
          assert.match(managerOutsideScope.message, /location/i);
        }

        const managerInvitesManager = await invite({
          invitedById: managerUser._id.toString(),
          actorRole: "manager",
          actorScope: [storeAId],
          role: "manager",
          email: "manager-2@example.com",
        });
        assert.equal(managerInvitesManager.success, false);
        if (!managerInvitesManager.success) {
          assert.equal(managerInvitesManager.status, 403);
        }

        const managerInvite = await invite({
          invitedById: managerUser._id.toString(),
          actorRole: "manager",
          actorScope: [storeAId],
          storeIds: [storeAId],
          email: "staff-a@example.com",
        });
        assert.equal(managerInvite.success, true);
        if (managerInvite.success) {
          assert.deepEqual(managerInvite.invite.storeIds, [storeAId]);
          assert.deepEqual(managerInvite.invite.storeNames, ["Main Shop"]);
        }

        const ownerInvite = await invite({ storeIds: [storeAId] });
        assert.equal(ownerInvite.success, true);
        if (!ownerInvite.success) return;

        // Re-inviting updates the pending invitation's locations in place.
        const resent = await invite({ storeIds: [storeBId] });
        assert.equal(resent.success, true);
        if (!resent.success) return;
        assert.equal(resent.invite._id, ownerInvite.invite._id);
        assert.equal(resent.invite.resent, true);
        assert.deepEqual(resent.invite.storeIds, [storeBId]);

        // A scoped manager only sees and revokes invitations inside scope.
        const managerList = await inviteService.listTenantInvitesService(
          tenantId,
          "manager",
          [storeAId],
        );
        assert.equal(managerList.success, true);
        if (managerList.success) {
          assert.equal(managerList.invites.length, 1);
          assert.equal(managerList.invites[0].email, "staff-a@example.com");
        }

        const managerRevokeOutside =
          await inviteService.revokeTenantInviteService({
            tenantId,
            inviteId: ownerInvite.invite._id,
            actorRole: "manager",
            actorScope: [storeAId],
          });
        assert.equal(managerRevokeOutside.success, false);
        if (!managerRevokeOutside.success) {
          assert.equal(managerRevokeOutside.status, 403);
        }

        const ownerRevoke = await inviteService.revokeTenantInviteService({
          tenantId,
          inviteId: ownerInvite.invite._id,
          actorRole: "owner",
          actorScope: null,
        });
        assert.equal(ownerRevoke.success, true);

        // Member lists are scoped for managers: owner plus teammates sharing
        // at least one location, never someone from another location.
        const managerMembers = await tenantService.listTenantMembersService(
          tenantId,
          managerUser._id.toString(),
          "manager",
          [storeAId],
        );
        assert.equal(managerMembers.success, true);
        if (managerMembers.success) {
          const ids = managerMembers.members.map((member) => member._id).sort();
          assert.deepEqual(
            ids,
            [
              owner._id.toString(),
              managerUser._id.toString(),
              staffA._id.toString(),
            ].sort(),
          );
        }

        const ownerMembers = await tenantService.listTenantMembersService(
          tenantId,
          owner._id.toString(),
          "owner",
          null,
        );
        assert.equal(ownerMembers.success, true);
        if (ownerMembers.success) {
          assert.equal(ownerMembers.members.length, 4);
        }

        // Managers remove only staff inside their locations; role and
        // location changes stay owner-only.
        const managerRemovesOutside =
          await tenantService.removeTenantMemberService({
            tenantId,
            actorId: managerUser._id.toString(),
            actorRole: "manager",
            actorScope: [storeAId],
            targetUserId: staffB._id.toString(),
          });
        assert.equal(managerRemovesOutside.success, false);
        if (!managerRemovesOutside.success) {
          assert.equal(managerRemovesOutside.status, 403);
        }

        const managerChangesRole =
          await tenantService.updateTenantMemberRoleService({
            tenantId,
            actorId: managerUser._id.toString(),
            actorRole: "manager",
            targetUserId: staffA._id.toString(),
            role: "manager",
          });
        assert.equal(managerChangesRole.success, false);
        if (!managerChangesRole.success) {
          assert.equal(managerChangesRole.status, 403);
        }

        const managerRemovesInside =
          await tenantService.removeTenantMemberService({
            tenantId,
            actorId: managerUser._id.toString(),
            actorRole: "manager",
            actorScope: [storeAId],
            targetUserId: staffA._id.toString(),
          });
        assert.equal(managerRemovesInside.success, true);

        const ownerReassigns =
          await tenantService.updateTenantMemberRoleService({
            tenantId,
            actorId: owner._id.toString(),
            actorRole: "owner",
            targetUserId: staffB._id.toString(),
            storeIds: [storeAId],
          });
        assert.equal(ownerReassigns.success, true);
        if (ownerReassigns.success) {
          assert.deepEqual(ownerReassigns.member.storeIds, [storeAId]);
          assert.deepEqual(ownerReassigns.member.storeNames, ["Main Shop"]);
        }

        const ownerAssignsForeign =
          await tenantService.updateTenantMemberRoleService({
            tenantId,
            actorId: owner._id.toString(),
            actorRole: "owner",
            targetUserId: staffB._id.toString(),
            storeIds: [foreignStore._id.toString()],
          });
        assert.equal(ownerAssignsForeign.success, false);
        if (!ownerAssignsForeign.success) {
          assert.equal(ownerAssignsForeign.status, 400);
        }

        // Accepting an invitation reactivates a removed member with the
        // invitation's locations copied onto the membership.
        const returning = await fixtures.makeUser({ name: "Returning Staff" });
        const oldTenant = await fixtures.makeTenant({ owner: returning._id });
        await memberModel.create({
          organizationId: oldTenant._id,
          userId: returning._id,
          role: "staff",
          status: "removed",
          removedAt: new Date(),
        });
        await invitationModule.default.create({
          organizationId: tenant._id,
          email: returning.email,
          role: "staff",
          status: "pending",
          expiresAt: new Date(Date.now() + 60_000),
          inviterId: owner._id,
          tokenHash: utils.hashToken("reactivate-token"),
          storeIds: [storeA._id],
        });
        const accepted = await inviteService.acceptTenantInviteService({
          token: "reactivate-token",
          sessionUserId: returning._id.toString(),
        });
        assert.equal(accepted.success, true);
        const reactivated = await memberModel
          .findOne({ userId: returning._id })
          .lean();
        assert.equal(reactivated?.organizationId.toString(), tenantId);
        assert.equal(reactivated?.status, "active");
        assert.deepEqual(
          reactivated?.storeIds?.map((id) => id.toString()),
          [storeAId],
        );
      },
    );

    await t.test(
      "legacy members and invitations are backfilled to active locations",
      async () => {
        const [
          fixtures,
          memberModule,
          invitationModule,
          { backfillMemberStoreScope },
        ] = await Promise.all([
          import("./fixtures.js"),
          import("../models/member.model.js"),
          import("../models/invitation.model.js"),
          import("../scripts/backfill-member-store-scope.js"),
        ]);
        const memberModel = memberModule.default;
        const invitationModel = invitationModule.default;

        const owner = await fixtures.makeUser({ name: "Legacy Owner" });
        const staff = await fixtures.makeUser({ name: "Legacy Staff" });
        const tenant = await fixtures.makeTenant({
          owner: owner._id,
          name: "Legacy Shop",
        });
        const storeA = await baseStore(tenant._id, owner._id, "Legacy A");
        const storeB = await baseStore(
          tenant._id,
          owner._id,
          "Legacy B",
          false,
        );

        await memberModel.create({
          organizationId: tenant._id,
          userId: owner._id,
          role: "owner",
          status: "active",
        });
        // No storeIds: a row created before location scoping existed.
        await memberModel.create({
          organizationId: tenant._id,
          userId: staff._id,
          role: "staff",
          status: "active",
        });
        // Raw insert: the model default would add an empty storeIds array, and
        // the backfill only touches rows that predate the field entirely.
        await invitationModel.collection.insertOne({
          organizationId: tenant._id,
          email: "legacy-invite@example.com",
          role: "staff",
          status: "pending",
          expiresAt: new Date(Date.now() + 60_000),
          inviterId: owner._id,
          createdAt: new Date(),
        });
        const expected = [storeA._id.toString(), storeB._id.toString()].sort();

        const dryRun = await backfillMemberStoreScope({ dryRun: true });
        assert.deepEqual(dryRun, { membersUpdated: 1, invitesUpdated: 1 });
        const untouched = await memberModel
          .findOne({ userId: staff._id })
          .lean();
        assert.equal(untouched?.storeIds, undefined);

        const applied = await backfillMemberStoreScope();
        assert.deepEqual(applied, { membersUpdated: 1, invitesUpdated: 1 });
        const pinned = await memberModel.findOne({ userId: staff._id }).lean();
        assert.deepEqual(
          pinned?.storeIds?.map((id) => id.toString()).sort(),
          expected,
        );
        const pinnedInvite = await invitationModel
          .findOne({ email: "legacy-invite@example.com" })
          .lean();
        assert.deepEqual(
          pinnedInvite?.storeIds?.map((id) => id.toString()).sort(),
          expected,
        );

        // Idempotent: a second run has nothing left to pin.
        const again = await backfillMemberStoreScope();
        assert.deepEqual(again, { membersUpdated: 0, invitesUpdated: 0 });
      },
    );

    await t.test(
      "scoped members only read and write their own locations",
      async () => {
        const [
          { createTestActor, moveActorToTenant, withServer },
          { default: notificationModel },
          { createNotification },
        ] = await Promise.all([
          import("./http-harness.js"),
          import("../models/notification.model.js"),
          import("../services/notification-feed.service.js"),
        ]);

        await withServer(async () => {
          const owner = await createTestActor({
            name: "Scope Owner",
            tenantName: "Scope Shop",
          });
          const storeBody = (location: string) => ({
            businessName: "Scope Shop",
            category: ["fabrics"],
            address: "12 Market Road, Lagos",
            store: { shop: "shop", location, landmark: "By the market" },
            lowStockThreshold: 3,
            leadTimeDays: 2,
          });

          const createStore = async (location: string): Promise<string> => {
            const response = await owner.request("/v1/stores", {
              method: "POST",
              body: storeBody(location),
            });
            assert.equal(response.status, 201, response.text);
            return response.json.body._id as string;
          };
          const storeA = await createStore("Main Shop");
          const storeB = await createStore("Warehouse");

          const productResponse = await owner.request("/v1/products", {
            method: "POST",
            body: {
              name: "Scoped Ankara",
              category: "fabrics",
              sellingUnit: "yard",
              prices: {
                retailPriceKobo: 500_000,
                semiWholesalePriceKobo: 450_000,
                bulkImporterPriceKobo: 400_000,
              },
              costPriceKobo: 300_000,
              stockByLocation: [
                { storeId: storeA, quantity: 5, condition: "new" },
                { storeId: storeB, quantity: 3, condition: "new" },
              ],
              reorderPoints: [{ storeId: storeA, value: 1 }],
            },
          });
          assert.equal(productResponse.status, 201, productResponse.text);
          const productId = productResponse.json.body._id as string;

          const staff = await createTestActor({
            name: "Shop Staff",
            role: "staff",
            tenantName: "Staff Placeholder",
          });
          await moveActorToTenant(staff, owner.tenantId, "staff", [storeA]);
          const manager = await createTestActor({
            name: "Shop Manager",
            role: "manager",
            tenantName: "Manager Placeholder",
          });
          await moveActorToTenant(manager, owner.tenantId, "manager", [storeA]);

          // The locations list itself is scoped.
          const ownerStores = await owner.request("/v1/stores");
          assert.equal(ownerStores.status, 200);
          assert.equal(ownerStores.json.body.length, 2);
          const staffStores = await staff.request("/v1/stores");
          assert.equal(staffStores.status, 200);
          assert.deepEqual(
            staffStores.json.body.map((store: { _id: string }) => store._id),
            [storeA],
          );
          const managerStores = await manager.request("/v1/stores");
          assert.equal(managerStores.json.body.length, 1);

          // The client reads the same scope from the session to hide controls.
          const staffMe = await staff.request("/v1/auth/me");
          assert.equal(staffMe.status, 200);
          assert.deepEqual(staffMe.json.body.storeIds, [storeA]);
          const ownerMe = await owner.request("/v1/auth/me");
          assert.equal(ownerMe.json.body.storeIds, null);

          // Product stock summaries only include the caller's locations.
          const staffProducts = await staff.request("/v1/products");
          assert.equal(staffProducts.status, 200);
          const staffProduct = staffProducts.json.body.items[0];
          assert.equal(staffProduct.quantityInStock, 5);
          assert.ok(
            staffProduct.stockByLocation.every(
              (stock: { storeId: string }) => stock.storeId === storeA,
            ),
          );

          const staffForeignFilter = await staff.request(
            `/v1/products?storeId=${storeB}`,
          );
          assert.equal(staffForeignFilter.status, 403);
          assert.match(staffForeignFilter.json.message, /location/i);
          const ownerFilter = await owner.request(
            `/v1/products?storeId=${storeB}`,
          );
          assert.equal(ownerFilter.status, 200);

          // Staff cannot change the catalogue, only stock.
          const staffProductEdit = await staff.request(
            `/v1/products/${productId}`,
            { method: "PATCH", body: { name: "Renamed by staff" } },
          );
          assert.equal(staffProductEdit.status, 403);

          // Stock actions are limited to assigned locations; a store from
          // another business is a 403 for a scoped member, 404 for the owner.
          const staffAdjustOwn = await staff.request(
            `/v1/stores/${storeA}/adjustments`,
            {
              method: "POST",
              body: { productId, newQuantity: 20, reason: "correction" },
            },
          );
          assert.equal(staffAdjustOwn.status, 200, staffAdjustOwn.text);
          const staffAdjustOutside = await staff.request(
            `/v1/stores/${storeB}/adjustments`,
            {
              method: "POST",
              body: { productId, newQuantity: 5, reason: "correction" },
            },
          );
          assert.equal(staffAdjustOutside.status, 403);

          const otherOwner = await createTestActor({
            name: "Other Owner",
            tenantName: "Other Shop",
          });
          const foreignStoreResponse = await otherOwner.request("/v1/stores", {
            method: "POST",
            body: storeBody("Foreign Shop"),
          });
          assert.equal(foreignStoreResponse.status, 201);
          const foreignStore = foreignStoreResponse.json.body._id as string;
          const staffAdjustForeign = await staff.request(
            `/v1/stores/${foreignStore}/adjustments`,
            {
              method: "POST",
              body: { productId, newQuantity: 5, reason: "correction" },
            },
          );
          assert.equal(staffAdjustForeign.status, 403);
          const ownerAdjustForeign = await owner.request(
            `/v1/stores/${foreignStore}/adjustments`,
            {
              method: "POST",
              body: { productId, newQuantity: 5, reason: "correction" },
            },
          );
          assert.equal(ownerAdjustForeign.status, 404);

          // Location activity and performance follow the same scope.
          const staffActivityOwn = await staff.request(
            `/v1/stores/${storeA}/activity?limit=5`,
          );
          assert.equal(staffActivityOwn.status, 200);
          const staffActivityOutside = await staff.request(
            `/v1/stores/${storeB}/activity`,
          );
          assert.equal(staffActivityOutside.status, 403);
          const staffPerformanceOutside = await staff.request(
            `/v1/stores/${storeB}/performance`,
          );
          assert.equal(staffPerformanceOutside.status, 403);
          const staffPerformanceOwn = await staff.request(
            `/v1/stores/${storeA}/performance`,
          );
          assert.equal(staffPerformanceOwn.status, 200);

          // A manager edits assigned location details, but never creates,
          // archives, deletes, or chooses the default location.
          const managerUpdateOwn = await manager.request(
            `/v1/stores/${storeA}`,
            { method: "PATCH", body: { lowStockThreshold: 4 } },
          );
          assert.equal(managerUpdateOwn.status, 200);
          const managerUpdateOutside = await manager.request(
            `/v1/stores/${storeB}`,
            { method: "PATCH", body: { lowStockThreshold: 4 } },
          );
          assert.equal(managerUpdateOutside.status, 403);
          const managerCreateStore = await manager.request("/v1/stores", {
            method: "POST",
            body: storeBody("Manager Shop"),
          });
          assert.equal(managerCreateStore.status, 403);
          const managerSetDefault = await manager.request(
            `/v1/stores/${storeA}/default`,
            { method: "PATCH" },
          );
          assert.equal(managerSetDefault.status, 403);
          const staffUpdateStore = await staff.request(
            `/v1/stores/${storeA}`,
            { method: "PATCH", body: { lowStockThreshold: 4 } },
          );
          assert.equal(staffUpdateStore.status, 403);

          // Invoices are scoped by the location they were issued from.
          const customerResponse = await owner.request("/v1/customers", {
            method: "POST",
            body: { name: "Scope Customer", phone: "+2348012345001" },
          });
          assert.equal(customerResponse.status, 201);
          const customerId = customerResponse.json.body._id as string;
          const unusedCustomer = await owner.request("/v1/customers", {
            method: "POST",
            body: { name: "Unused Customer", phone: "+2348012345002" },
          });
          const unusedCustomerId = unusedCustomer.json.body._id as string;

          const invoiceBody = (storeId: string) => ({
            customerId,
            storeId,
            items: [{ productId, quantity: 1 }],
            carryPreviousBalance: false,
            overrideCreditLimit: false,
          });
          const invoiceB = await owner.request("/v1/invoices", {
            method: "POST",
            body: invoiceBody(storeB),
          });
          assert.equal(invoiceB.status, 201, invoiceB.text);
          const invoiceBId = invoiceB.json.body.invoice._id as string;
          const invoiceBNumber = invoiceB.json.body.invoice.number as string;

          const managerInvoiceOutside = await manager.request("/v1/invoices", {
            method: "POST",
            body: invoiceBody(storeB),
          });
          assert.equal(managerInvoiceOutside.status, 403);
          const invoiceA = await manager.request("/v1/invoices", {
            method: "POST",
            body: invoiceBody(storeA),
          });
          assert.equal(invoiceA.status, 201, invoiceA.text);
          const invoiceAId = invoiceA.json.body.invoice._id as string;
          const invoiceANumber = invoiceA.json.body.invoice.number as string;

          // Another location's invoice is indistinguishable from a missing one.
          const staffInvoiceOutside = await staff.request(
            `/v1/invoices/${invoiceBId}`,
          );
          assert.equal(staffInvoiceOutside.status, 404);
          const ownerInvoice = await owner.request(
            `/v1/invoices/${invoiceBId}`,
          );
          assert.equal(ownerInvoice.status, 200);

          // Payments inherit their invoice's location.
          const ownerPayment = await owner.request(
            `/v1/invoices/${invoiceBId}/payments`,
            { method: "POST", body: { amountKobo: 100_000, method: "cash" } },
          );
          assert.equal(ownerPayment.status, 200, ownerPayment.text);
          const managerPayment = await manager.request(
            `/v1/invoices/${invoiceAId}/payments`,
            { method: "POST", body: { amountKobo: 100_000, method: "cash" } },
          );
          assert.equal(managerPayment.status, 200, managerPayment.text);

          const managerPayments = await manager.request(
            "/v1/payments?limit=50",
          );
          assert.equal(managerPayments.status, 200);
          assert.ok(managerPayments.json.body.items.length >= 1);
          assert.ok(
            managerPayments.json.body.items.every(
              (payment: { invoice: { _id: string } | null }) =>
                payment.invoice?._id === invoiceAId,
            ),
          );
          const ownerPayments = await owner.request("/v1/payments?limit=50");
          assert.ok(
            ownerPayments.json.body.items.some(
              (payment: { invoice: { _id: string } | null }) =>
                payment.invoice?._id === invoiceBId,
            ),
          );
          const managerPaymentFilterOutside = await manager.request(
            `/v1/payments?storeId=${storeB}`,
          );
          assert.equal(managerPaymentFilterOutside.status, 403);
          const ownerPaymentFilter = await owner.request(
            `/v1/payments?storeId=${storeB}`,
          );
          assert.equal(ownerPaymentFilter.status, 200);

          // Customers are shared, but their invoice history is scoped, and
          // tenant-wide actions (delete, statement link) stay with the owner
          // or an unrestricted manager.
          const managerCustomer = await manager.request(
            `/v1/customers/${customerId}`,
          );
          assert.equal(managerCustomer.status, 200);
          assert.equal(managerCustomer.json.body.statementUrl, "");
          assert.ok(
            managerCustomer.json.body.invoices.every(
              (invoice: { _id: string }) => invoice._id === invoiceAId,
            ),
          );
          const ownerCustomer = await owner.request(
            `/v1/customers/${customerId}`,
          );
          assert.match(ownerCustomer.json.body.statementUrl, /\/statement\//);
          assert.ok(
            ownerCustomer.json.body.invoices.some(
              (invoice: { _id: string }) => invoice._id === invoiceBId,
            ),
          );

          const managerDeleteCustomer = await manager.request(
            `/v1/customers/${unusedCustomerId}`,
            { method: "DELETE" },
          );
          assert.equal(managerDeleteCustomer.status, 403);
          const ownerDeleteCustomer = await owner.request(
            `/v1/customers/${unusedCustomerId}`,
            { method: "DELETE" },
          );
          assert.equal(ownerDeleteCustomer.status, 200);

          // Transfers: visible when either end is in scope, create needs both
          // ends, dispatch needs the source, receive needs the destination.
          const transferResponse = await owner.request("/v1/transfers", {
            method: "POST",
            body: {
              productId,
              fromStoreId: storeA,
              toStoreId: storeB,
              quantity: 2,
              condition: "new",
            },
          });
          assert.equal(transferResponse.status, 201, transferResponse.text);
          const transferId = transferResponse.json.body._id as string;

          const staffTransferFromOutside = await staff.request(
            "/v1/transfers",
            {
              method: "POST",
              body: {
                productId,
                fromStoreId: storeB,
                toStoreId: storeA,
                quantity: 1,
                condition: "new",
              },
            },
          );
          assert.equal(staffTransferFromOutside.status, 403);

          const staffTransferList = await staff.request("/v1/transfers");
          assert.equal(staffTransferList.status, 200);
          assert.equal(staffTransferList.json.body.length, 1);
          const staffDispatch = await staff.request(
            `/v1/transfers/${transferId}/dispatch`,
            { method: "PATCH", body: {} },
          );
          assert.equal(staffDispatch.status, 200, staffDispatch.text);
          const staffReceive = await staff.request(
            `/v1/transfers/${transferId}/received`,
            { method: "PATCH", body: { receivedQuantity: 2 } },
          );
          assert.equal(staffReceive.status, 403);
          const ownerReceive = await owner.request(
            `/v1/transfers/${transferId}/received`,
            { method: "PATCH", body: { receivedQuantity: 2 } },
          );
          assert.equal(ownerReceive.status, 200, ownerReceive.text);

          // Audit rows are tagged by location; a scoped manager sees only
          // rows for their own locations, while tenant-wide rows stay with
          // the owner.
          const ownerStoreUpdate = await owner.request(
            `/v1/stores/${storeB}`,
            { method: "PATCH", body: { lowStockThreshold: 7 } },
          );
          assert.equal(ownerStoreUpdate.status, 200);
          const managerAudit = await manager.request("/v1/audit?limit=50");
          assert.equal(managerAudit.status, 200);
          assert.ok(
            managerAudit.json.body.items.every(
              (item: { targetId?: string }) => item.targetId !== storeB,
            ),
          );
          assert.ok(
            managerAudit.json.body.items.some(
              (item: { targetId?: string }) => item.targetId === storeA,
            ),
          );
          const ownerAudit = await owner.request("/v1/audit?limit=50");
          assert.ok(
            ownerAudit.json.body.items.some(
              (item: { targetId?: string }) => item.targetId === storeB,
            ),
          );

          // Notifications are scoped the same way, including read/dismiss.
          const tag = randomUUID();
          const scopedTitle = `Warehouse-only notice ${tag}`;
          await createNotification({
            tenantId: owner.tenantId,
            storeId: storeB,
            type: "low_stock",
            title: scopedTitle,
            message: "Only the warehouse should see this.",
            dedupeKey: `scope-test:${tag}`,
          });
          const stored = await notificationModel.findOne({
            title: scopedTitle,
          });
          assert.ok(stored);
          const storedId = stored._id.toString();

          const managerInbox = await manager.request(
            "/v1/notifications/inbox?page=1&limit=50",
          );
          assert.equal(managerInbox.status, 200);
          assert.ok(
            managerInbox.json.body.items.every(
              (item: { title: string }) => item.title !== scopedTitle,
            ),
          );
          const ownerInbox = await owner.request(
            "/v1/notifications/inbox?page=1&limit=50",
          );
          assert.ok(
            ownerInbox.json.body.items.some(
              (item: { title: string }) => item.title === scopedTitle,
            ),
          );
          const managerReadOutside = await manager.request(
            `/v1/notifications/${storedId}/read`,
            { method: "PATCH" },
          );
          assert.equal(managerReadOutside.status, 404);
          const ownerRead = await owner.request(
            `/v1/notifications/${storedId}/read`,
            { method: "PATCH" },
          );
          assert.equal(ownerRead.status, 200);

          // Purchase orders and supplier summaries are scoped by delivery
          // location.
          const supplierResponse = await owner.request("/v1/suppliers", {
            method: "POST",
            body: { name: "Scope Supplier", phone: "+2348012345003" },
          });
          assert.equal(supplierResponse.status, 201);
          const supplierId = supplierResponse.json.body.supplier._id as string;
          const createPo = async (storeId: string) => {
            const response = await owner.request("/v1/purchase-orders", {
              method: "POST",
              body: {
                supplierId,
                storeId,
                items: [{ productId, quantity: 1 }],
              },
            });
            assert.equal(response.status, 201, response.text);
            return response.json.body.purchaseOrder._id as string;
          };
          const poA = await createPo(storeA);
          const poB = await createPo(storeB);

          const managerPoList = await manager.request(
            "/v1/purchase-orders?limit=20",
          );
          assert.equal(managerPoList.status, 200);
          assert.ok(managerPoList.json.body.orders.length >= 1);
          assert.ok(
            managerPoList.json.body.orders.every(
              (order: { store: { _id: string } }) =>
                order.store._id === storeA,
            ),
          );
          const managerPoOutside = await manager.request(
            `/v1/purchase-orders/${poB}`,
          );
          assert.equal(managerPoOutside.status, 404);
          const managerPoCreateOutside = await manager.request(
            "/v1/purchase-orders",
            {
              method: "POST",
              body: {
                supplierId,
                storeId: storeB,
                items: [{ productId, quantity: 1 }],
              },
            },
          );
          assert.equal(managerPoCreateOutside.status, 403);

          const managerSupplier = await manager.request(
            `/v1/suppliers/${supplierId}`,
          );
          assert.equal(managerSupplier.status, 200);
          assert.ok(
            managerSupplier.json.body.recentOrders.every(
              (order: { _id: string }) => order._id === poA,
            ),
          );
          const ownerSupplier = await owner.request(
            `/v1/suppliers/${supplierId}`,
          );
          assert.ok(
            ownerSupplier.json.body.recentOrders.some(
              (order: { _id: string }) => order._id === poB,
            ),
          );

          // Reports and CSV exports filter to the caller's locations.
          const managerProfit = await manager.request(
            "/v1/reports/profit?range=month",
          );
          assert.equal(managerProfit.status, 200);
          const managerCsv = await manager.request(
            "/v1/reports/export?dataset=invoices&range=month",
          );
          assert.equal(managerCsv.status, 200);
          assert.ok(managerCsv.text.includes(invoiceANumber));
          assert.ok(!managerCsv.text.includes(invoiceBNumber));
          const ownerCsv = await owner.request(
            "/v1/reports/export?dataset=invoices&range=month",
          );
          assert.ok(ownerCsv.text.includes(invoiceANumber));
          assert.ok(ownerCsv.text.includes(invoiceBNumber));

          // A member row without storeIds keeps the pre-scoping behaviour
          // (all active locations) until the backfill pins it.
          const legacy = await createTestActor({
            name: "Legacy Staff",
            role: "staff",
            tenantName: "Legacy Placeholder",
          });
          await moveActorToTenant(legacy, owner.tenantId, "staff");
          const legacyStores = await legacy.request("/v1/stores");
          assert.equal(legacyStores.status, 200);
          assert.equal(legacyStores.json.body.length, 2);
        });
      },
    );
  } finally {
    await db.close();
  }
});
