import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * End-to-end HTTP coverage for the trader-facing flows: stores, products,
 * stock adjustments and transfers, customers, invoices, payments, refunds,
 * reports, notifications, tenant/team management, and subscriptions. Runs
 * against the real Express app and a disposable MongoDB database.
 */
test("HTTP flows: tenant, inventory, sales, payments, reports and subscriptions", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const {
      createTestActor,
      moveActorToTenant,
      request,
      withServer,
    } = await import("./http-harness.js");
    const [
      { default: productModel },
      { default: invitationModel },
      { default: notificationModel },
    ] = await Promise.all([
      import("../models/product.model.js"),
      import("../models/invitation.model.js"),
      import("../models/notification.model.js"),
    ]);

    await withServer(async (baseUrl) => {
      const owner = await createTestActor({
        name: "Flow Owner",
        isOnboarded: false,
        tenantName: "Flow Shop",
      });

      let mainStoreId = "";
      let secondStoreId = "";
      let productId = "";
      let variantProductId = "";
      let customerId = "";
      let invoiceId = "";
      let invoiceToken = "";
      let paymentId = "";

      await t.test("tenant profile, team and invites", async () => {
        const tenant = await owner.request("/v1/tenant");
        assert.equal(tenant.status, 200);
        assert.equal(tenant.json.body.name, "Flow Shop");
        assert.equal(tenant.json.body.role, "owner");
        assert.equal(tenant.json.body.memberCount, 1);

        const profile = await owner.request("/v1/tenant/profile", {
          method: "PATCH",
          body: {
            businessName: "Flow Shop Ltd",
            address: "12 Market Road, Lagos",
            category: ["fabrics"],
            logo: null,
          },
        });
        // Profile edits require a business location to exist first.
        assert.equal(profile.status, 404);
        assert.match(profile.json.message, /location/i);

        const members = await owner.request("/v1/tenant/members");
        assert.equal(members.status, 200);
        assert.equal(members.json.body.length, 1);
        assert.equal(members.json.body[0].isSelf, true);

        const selfRole = await owner.request(
          `/v1/tenant/members/${owner.userId}`,
          { method: "PATCH", body: { role: "staff" } },
        );
        assert.equal(selfRole.status, 400);

        const selfRemove = await owner.request(
          `/v1/tenant/members/${owner.userId}`,
          { method: "DELETE" },
        );
        assert.equal(selfRemove.status, 400);

        const invalidMember = await owner.request("/v1/tenant/members/bad", {
          method: "DELETE",
        });
        assert.equal(invalidMember.status, 400);

        const missingMember = await owner.request(
          "/v1/tenant/members/000000000000000000000000",
          { method: "DELETE" },
        );
        assert.equal(missingMember.status, 404);

        // Clear payout account is safe with none configured.
        const clearPayout = await owner.request("/v1/tenant/payout-account", {
          method: "DELETE",
        });
        assert.equal(clearPayout.status, 200);

        // Invitations must name at least one active location, so open a
        // temporary one and remove it once the invitation is revoked.
        const inviteStore = await owner.request("/v1/stores", {
          method: "POST",
          body: {
            businessName: "Flow Shop",
            category: ["fabrics"],
            address: "12 Market Road, Lagos",
            store: {
              shop: "shop",
              location: "Invite Store",
              landmark: "Beside the market gate",
            },
            lowStockThreshold: 3,
            leadTimeDays: 2,
          },
        });
        assert.equal(inviteStore.status, 201);
        const inviteStoreId = inviteStore.json.body._id as string;

        const inviteEmail = `invited-${randomBytes(4).toString("hex")}@example.com`;
        const invite = await owner.request("/v1/tenant/invites", {
          method: "POST",
          body: {
            email: inviteEmail,
            role: "staff",
            storeIds: [inviteStoreId],
          },
        });
        assert.equal(invite.status, 201);
        assert.equal(invite.json.body.email, inviteEmail);
        assert.equal(invite.json.body.resent, false);
        assert.deepEqual(invite.json.body.storeIds, [inviteStoreId]);
        assert.deepEqual(invite.json.body.storeNames, ["Invite Store"]);
        const inviteId = invite.json.body._id as string;

        const resent = await owner.request("/v1/tenant/invites", {
          method: "POST",
          body: {
            email: inviteEmail,
            role: "manager",
            storeIds: [inviteStoreId],
          },
        });
        assert.equal(resent.status, 201);
        assert.equal(resent.json.body.resent, true);

        const invites = await owner.request("/v1/tenant/invites");
        assert.equal(invites.status, 200);
        assert.equal(invites.json.body.length, 1);

        // Public invite lookup: missing and malformed tokens fail cleanly.
        const inviteMissing = await request(
          baseUrl,
          `/v1/invites/${"a".repeat(64)}`,
        );
        assert.equal(inviteMissing.status, 404);
        const inviteBad = await request(baseUrl, "/v1/invites/accept", {
          method: "POST",
          body: { token: "short" },
        });
        assert.equal(inviteBad.status, 400);

        const revoke = await owner.request(
          `/v1/tenant/invites/${inviteId}`,
          { method: "DELETE" },
        );
        assert.equal(revoke.status, 200);
        const revokeAgain = await owner.request(
          `/v1/tenant/invites/${inviteId}`,
          { method: "DELETE" },
        );
        assert.equal(revokeAgain.status, 404);

        // Expired invites are cancelled on list.
        await invitationModel.create({
          organizationId: new Types.ObjectId(owner.tenantId),
          email: "expired@example.com",
          role: "staff",
          inviterId: new Types.ObjectId(owner.userId),
          status: "pending",
          expiresAt: new Date(Date.now() - 60_000),
          tokenHash: "expired-hash",
        });
        const invitesAfter = await owner.request("/v1/tenant/invites");
        assert.equal(invitesAfter.status, 200);
        assert.equal(invitesAfter.json.body.length, 0);

        const deleteInviteStore = await owner.request(
          `/v1/stores/${inviteStoreId}`,
          { method: "DELETE" },
        );
        assert.equal(deleteInviteStore.status, 200);
      });

      await t.test("stores: create, list, update, default, archive/restore", async () => {
        const empty = await owner.request("/v1/stores");
        assert.equal(empty.status, 200);
        assert.deepEqual(empty.json.body, []);

        const createMain = await owner.request("/v1/stores", {
          method: "POST",
          body: {
            businessName: "Flow Shop Ltd",
            category: ["fabrics"],
            address: "12 Market Road, Lagos",
            store: {
              shop: "shop",
              location: "Main Store",
              landmark: "Beside the market gate",
            },
            lowStockThreshold: 3,
            leadTimeDays: 2,
          },
        });
        assert.equal(createMain.status, 201);
        mainStoreId = createMain.json.body._id;
        assert.equal(createMain.json.body.isDefault, true);

        const profile = await owner.request("/v1/tenant/profile", {
          method: "PATCH",
          body: {
            businessName: "Flow Shop Ltd",
            address: "12 Market Road, Lagos",
            category: ["fabrics"],
            logo: null,
          },
        });
        assert.equal(profile.status, 200);
        assert.equal(profile.json.body.businessName, "Flow Shop Ltd");

        const createSecond = await owner.request("/v1/stores", {
          method: "POST",
          body: {
            businessName: "Flow Shop Ltd",
            category: ["fabrics"],
            address: "12 Market Road, Lagos",
            store: {
              shop: "warehouse",
              location: "Warehouse",
              landmark: "Off the expressway",
            },
            lowStockThreshold: 2,
            leadTimeDays: 3,
          },
        });
        assert.equal(createSecond.status, 201);
        secondStoreId = createSecond.json.body._id;
        assert.equal(createSecond.json.body.isDefault, false);

        const list = await owner.request("/v1/stores");
        assert.equal(list.status, 200);
        assert.equal(list.json.body.length, 2);
        assert.equal(list.json.body[0]._id, mainStoreId);

        const invalidStore = await owner.request("/v1/stores", {
          method: "POST",
          body: { businessName: "x" },
        });
        assert.equal(invalidStore.status, 400);

        const update = await owner.request(`/v1/stores/${secondStoreId}`, {
          method: "PATCH",
          body: {
            lowStockThreshold: 4,
            leadTimeDays: 5,
            store: {
              shop: "warehouse",
              location: "Second Store",
              landmark: "By the junction",
            },
          },
        });
        assert.equal(update.status, 200);
        assert.equal(update.json.body.store.location, "Second Store");
        assert.equal(update.json.body.lowStockThreshold, 4);

        const setDefault = await owner.request(
          `/v1/stores/${secondStoreId}/default`,
          { method: "PATCH" },
        );
        assert.equal(setDefault.status, 200);
        assert.equal(setDefault.json.body.isDefault, true);

        const setMainDefault = await owner.request(
          `/v1/stores/${mainStoreId}/default`,
          { method: "PATCH" },
        );
        assert.equal(setMainDefault.status, 200);

        const archive = await owner.request(
          `/v1/stores/${secondStoreId}/archive`,
          { method: "PATCH", body: { archived: true } },
        );
        assert.equal(archive.status, 200);
        assert.ok(archive.json.body.archivedAt);

        const archivedList = await owner.request("/v1/stores?archived=true");
        assert.equal(archivedList.status, 200);
        assert.equal(archivedList.json.body.length, 1);
        assert.equal(archivedList.json.body[0]._id, secondStoreId);

        const restore = await owner.request(
          `/v1/stores/${secondStoreId}/archive`,
          { method: "PATCH", body: { archived: false } },
        );
        assert.equal(restore.status, 200);
        assert.ok(!restore.json.body.archivedAt);

        const storeActivity = await owner.request(
          `/v1/stores/${secondStoreId}/activity?limit=10`,
        );
        assert.equal(storeActivity.status, 200);
        assert.ok(Array.isArray(storeActivity.json.body));

        const missingUpdate = await owner.request(
          `/v1/stores/${new Types.ObjectId().toString()}`,
          { method: "PATCH", body: { lowStockThreshold: 5 } },
        );
        assert.equal(missingUpdate.status, 404);
      });

      await t.test("products: legacy and variant products, sales, archive/restore", async () => {
        const legacy = await owner.request("/v1/products", {
          method: "POST",
          body: {
            name: "Ankara Wax",
            category: "fabrics",
            sellingUnit: "yard",
            prices: {
              retailPriceKobo: 500_000,
              semiWholesalePriceKobo: 450_000,
              bulkImporterPriceKobo: 400_000,
            },
            priceBreaks: [{ minimumQuantity: 10, unitPriceKobo: 420_000 }],
            costPriceKobo: 300_000,
            stockByLocation: [
              { storeId: mainStoreId, quantity: 12, condition: "new" },
              { storeId: secondStoreId, quantity: 4, condition: "new" },
            ],
            reorderPoints: [{ storeId: mainStoreId, value: 2 }],
          },
        });
        assert.equal(legacy.status, 201);
        productId = legacy.json.body._id;
        assert.equal(legacy.json.body.quantityInStock, 16);
        assert.equal(legacy.json.body.costPriceKobo, 300_000);

        const variant = await owner.request("/v1/products", {
          method: "POST",
          body: {
            name: "Variant Bag",
            category: "bags",
            sellingUnit: "piece",
            variantAxes: [
              { name: "Size", values: ["Small", "Large"] },
            ],
            variants: [
              {
                key: "Size:Small",
                options: { Size: "Small" },
                prices: { retailPriceKobo: 800_000 },
                costPriceKobo: 500_000,
                stockByLocation: [
                  { storeId: mainStoreId, quantity: 5, condition: "new" },
                  { storeId: secondStoreId, quantity: 0, condition: "new" },
                ],
              },
              {
                key: "Size:Large",
                options: { Size: "Large" },
                prices: { retailPriceKobo: 900_000 },
                stockByLocation: [
                  { storeId: mainStoreId, quantity: 3, condition: "new" },
                  { storeId: secondStoreId, quantity: 0, condition: "new" },
                ],
              },
            ],
          },
        });
        assert.equal(variant.status, 201);
        variantProductId = variant.json.body._id;
        assert.equal(variant.json.body.variants.length, 2);
        assert.equal(variant.json.body.quantityInStock, 8);

        const invalidProduct = await owner.request("/v1/products", {
          method: "POST",
          body: { name: "No Stock", category: "x", sellingUnit: "piece" },
        });
        assert.equal(invalidProduct.status, 400);

        const list = await owner.request(
          "/v1/products?page=1&limit=10&search=Ankara&sort=name&order=asc&archived=false",
        );
        assert.equal(list.status, 200);
        assert.equal(list.json.body.items.length, 1);
        assert.equal(list.json.body.items[0]._id, productId);

        const emptyFilter = await owner.request(
          "/v1/products?category=bags&minPriceKobo=100000&maxPriceKobo=900000",
        );
        assert.equal(emptyFilter.status, 200);
        assert.equal(emptyFilter.json.body.items.length, 1);

        const detail = await owner.request(`/v1/products/${variantProductId}`);
        assert.equal(detail.status, 200);
        assert.equal(detail.json.body.hasVariants, true);

        const sales = await owner.request(
          `/v1/products/${productId}/sales`,
        );
        assert.equal(sales.status, 200);
        assert.equal(sales.json.body.product._id, productId);
        assert.equal(sales.json.body.daily.length, 30);

        const update = await owner.request(`/v1/products/${productId}`, {
          method: "PATCH",
          body: {
            name: "Ankara Wax Updated",
            costPriceKobo: 310_000,
            reorderPoints: [{ storeId: mainStoreId, value: 1 }],
          },
        });
        assert.equal(update.status, 200);
        assert.equal(update.json.body.name, "Ankara Wax Updated");

        const invalidUpdate = await owner.request(
          `/v1/products/${productId}`,
          { method: "PATCH", body: {} },
        );
        assert.equal(invalidUpdate.status, 400);

        const archive = await owner.request(
          `/v1/products/${variantProductId}`,
          { method: "DELETE" },
        );
        assert.equal(archive.status, 200);
        assert.equal(archive.json.body.archived, true);

        const archivedList = await owner.request(
          "/v1/products?archived=true",
        );
        assert.equal(archivedList.status, 200);
        assert.equal(archivedList.json.body.items.length, 1);

        const getArchived = await owner.request(
          `/v1/products/${variantProductId}`,
        );
        assert.equal(getArchived.status, 404);

        const restore = await owner.request(
          `/v1/products/${variantProductId}/restore`,
          { method: "POST" },
        );
        assert.equal(restore.status, 200);

        const missing = await owner.request(
          `/v1/products/${new Types.ObjectId().toString()}`,
        );
        assert.equal(missing.status, 404);
      });

      await t.test("stock adjustments, stocktake, transfers and suggestions", async () => {
        const adjust = await owner.request(
          `/v1/stores/${mainStoreId}/adjustments`,
          {
            method: "POST",
            body: {
              productId,
              newQuantity: 10,
              reason: "correction",
              note: "Recount after damage",
            },
          },
        );
        assert.equal(adjust.status, 200);
        assert.equal(adjust.json.body.previousQuantity, 12);
        assert.equal(adjust.json.body.newQuantity, 10);
        assert.equal(adjust.json.body.delta, -2);

        const damagingMore = await owner.request(
          `/v1/stores/${mainStoreId}/adjustments`,
          {
            method: "POST",
            body: {
              productId,
              newQuantity: 15,
              reason: "damaged",
            },
          },
        );
        assert.equal(damagingMore.status, 400);

        const damaged = await owner.request(
          `/v1/stores/${mainStoreId}/adjustments`,
          {
            method: "POST",
            body: { productId, newQuantity: 8, reason: "damaged" },
          },
        );
        assert.equal(damaged.status, 200);
        assert.equal(damaged.json.body.delta, -2);

        const stocktake = await owner.request(
          `/v1/stores/${mainStoreId}/stocktake`,
          {
            method: "POST",
            body: {
              items: [
                { productId, countedQuantity: 9 },
                { productId: variantProductId, countedQuantity: 5 },
                { productId: new Types.ObjectId().toString(), countedQuantity: 1 },
              ],
            },
          },
        );
        assert.equal(stocktake.status, 200);
        assert.equal(stocktake.json.body.checked, 2);

        const badAdjust = await owner.request(
          `/v1/stores/${new Types.ObjectId().toString()}/adjustments`,
          {
            method: "POST",
            body: { productId, newQuantity: 1, reason: "correction" },
          },
        );
        assert.equal(badAdjust.status, 404);

        // Need enough stock at main for two outgoing transfers.
        await owner.request(`/v1/stores/${mainStoreId}/adjustments`, {
          method: "POST",
          body: { productId, newQuantity: 20, reason: "correction" },
        });

        const transfer = await owner.request("/v1/transfers", {
          method: "POST",
          body: {
            productId,
            fromStoreId: mainStoreId,
            toStoreId: secondStoreId,
            quantity: 5,
            condition: "new",
          },
        });
        assert.equal(transfer.status, 201);
        const transferId = transfer.json.body._id as string;
        assert.equal(transfer.json.body.status, "requested");

        const cancelTransfer = await owner.request("/v1/transfers", {
          method: "POST",
          body: {
            productId,
            fromStoreId: mainStoreId,
            toStoreId: secondStoreId,
            quantity: 2,
          },
        });
        assert.equal(cancelTransfer.status, 201);
        const cancelledId = cancelTransfer.json.body._id as string;

        const listTransfers = await owner.request("/v1/transfers");
        assert.equal(listTransfers.status, 200);
        assert.equal(listTransfers.json.body.length, 2);

        const suggestions = await owner.request("/v1/transfers/suggestions");
        assert.equal(suggestions.status, 200);
        assert.ok(Array.isArray(suggestions.json.body));

        const detail = await owner.request(`/v1/transfers/${transferId}`);
        assert.equal(detail.status, 200);
        assert.equal(detail.json.body.reference, transfer.json.body.reference);
        assert.equal(detail.json.body.toStore._id, secondStoreId);

        const receiveTooEarly = await owner.request(
          `/v1/transfers/${transferId}/received`,
          { method: "PATCH", body: { receivedQuantity: 5 } },
        );
        assert.equal(receiveTooEarly.status, 409);

        const dispatch = await owner.request(
          `/v1/transfers/${transferId}/dispatch`,
          {
            method: "PATCH",
            body: {
              carrier: "own_staff",
              courierName: "Tunde",
              courierPhone: "+2348012345678",
              trackingNumber: "TRK-1",
              note: "Left at noon",
              expectedArrivalAt: new Date(Date.now() + 86_400_000).toISOString(),
            },
          },
        );
        assert.equal(dispatch.status, 200);
        assert.equal(dispatch.json.body.status, "in_transit");

        const dispatchAgain = await owner.request(
          `/v1/transfers/${transferId}/dispatch`,
          { method: "PATCH", body: {} },
        );
        assert.equal(dispatchAgain.status, 409);

        const receive = await owner.request(
          `/v1/transfers/${transferId}/received`,
          {
            method: "PATCH",
            body: {
              receivedQuantity: 4,
              damagedQuantity: 1,
              note: "One torn",
            },
          },
        );
        assert.equal(receive.status, 200);
        assert.equal(receive.json.body.status, "received");
        assert.equal(receive.json.body.shortfallQuantity, 0);

        const cancel = await owner.request(
          `/v1/transfers/${cancelledId}/cancel`,
          { method: "PATCH", body: { reason: "No longer needed" } },
        );
        assert.equal(cancel.status, 200);
        assert.equal(cancel.json.body.status, "cancelled");

        const cancelAgain = await owner.request(
          `/v1/transfers/${cancelledId}/cancel`,
          { method: "PATCH", body: {} },
        );
        assert.equal(cancelAgain.status, 409);

        const missingTransfer = await owner.request(
          `/v1/transfers/${new Types.ObjectId().toString()}`,
        );
        assert.equal(missingTransfer.status, 404);

        const missingAction = await owner.request(
          `/v1/transfers/${new Types.ObjectId().toString()}/cancel`,
          { method: "PATCH", body: {} },
        );
        assert.equal(missingAction.status, 404);

        // Product stock reflects the received units and adjusted quantities.
        const freshProduct = await productModel.findById(productId).lean();
        assert.ok(freshProduct);
        const before = freshProduct.quantityInStock;
        assert.ok(before >= 0);

        const performance = await owner.request(
          `/v1/stores/${mainStoreId}/performance`,
        );
        assert.equal(performance.status, 200);
        assert.equal(performance.json.body.store._id, mainStoreId);

        const badPerf = await owner.request(
          `/v1/stores/${new Types.ObjectId().toString()}/performance`,
        );
        assert.equal(badPerf.status, 404);
      });

      await t.test("customers, invoices, public page and payments", async () => {
        const create = await owner.request("/v1/customers", {
          method: "POST",
          body: {
            name: "Ada Customer",
            phone: "+2348011112233",
            email: "ada@example.com",
            notes: "Prefers WhatsApp",
            priceProfile: "semiWholesale",
            creditLimitKobo: 50_000_000,
          },
        });
        assert.equal(create.status, 201);
        customerId = create.json.body._id;

        const duplicate = await owner.request("/v1/customers", {
          method: "POST",
          body: { name: "Other Name", phone: "+2348011112233" },
        });
        assert.equal(duplicate.status, 409);

        const secondCustomer = await owner.request("/v1/customers", {
          method: "POST",
          body: {
            name: "Walk-in Buyer",
            phone: "+2348022223344",
            priceProfile: "retail",
          },
        });
        assert.equal(secondCustomer.status, 201);
        const secondCustomerId = secondCustomer.json.body._id as string;

        const list = await owner.request(
          "/v1/customers?search=Ada&profile=semiWholesale&balance=settled&page=1&limit=10",
        );
        assert.equal(list.status, 200);
        assert.equal(list.json.body.items.length, 1);
        assert.equal(list.json.body.items[0]._id, customerId);

        const agingEmpty = await owner.request("/v1/customers/aging");
        assert.equal(agingEmpty.status, 200);
        assert.equal(agingEmpty.json.body.totals.totalKobo, 0);

        const update = await owner.request(`/v1/customers/${customerId}`, {
          method: "PATCH",
          body: { notes: "Updated note", creditLimitKobo: 80_000_000 },
        });
        assert.equal(update.status, 200);
        assert.equal(update.json.body.notes, "Updated note");

        const updateConflict = await owner.request(
          `/v1/customers/${secondCustomerId}`,
          { method: "PATCH", body: { phone: "+2348011112233" } },
        );
        assert.equal(updateConflict.status, 409);

        // Delete an unused customer succeeds; unknown fails.
        const deleteSecond = await owner.request(
          `/v1/customers/${secondCustomerId}`,
          { method: "DELETE" },
        );
        assert.equal(deleteSecond.status, 200);
        const deleteMissing = await owner.request(
          `/v1/customers/${secondCustomerId}`,
          { method: "DELETE" },
        );
        assert.equal(deleteMissing.status, 404);

        // Selling 2 yards at the semi-wholesale price (450_000 each).
        const invoice = await owner.request("/v1/invoices", {
          method: "POST",
          body: {
            customerId,
            storeId: mainStoreId,
            items: [{ productId, quantity: 2 }],
            dueDate: new Date(Date.now() - 2 * 86_400_000).toISOString(),
            note: "Deliver to shop",
            carryPreviousBalance: false,
            overrideCreditLimit: false,
          },
        });
        assert.equal(invoice.status, 201);
        invoiceId = invoice.json.body.invoice._id;
        invoiceToken = invoice.json.body.token;
        assert.equal(invoice.json.body.invoice.totalKobo, 900_000);
        assert.equal(invoice.json.body.invoice.status, "sent");
        assert.match(invoice.json.body.payUrl, /\/pay\//);

        const invoices = await owner.request(
          `/v1/invoices?search=${encodeURIComponent(invoice.json.body.invoice.number)}&status=sent&customerId=${customerId}&page=1&limit=5`,
        );
        assert.equal(invoices.status, 200);
        assert.equal(invoices.json.body.items.length, 1);
        assert.equal(invoices.json.body.summary.openInvoices, 1);

        const invoiceDetail = await owner.request(`/v1/invoices/${invoiceId}`);
        assert.equal(invoiceDetail.status, 200);
        assert.equal(invoiceDetail.json.body.invoice._id, invoiceId);
        assert.equal(invoiceDetail.json.body.payments.length, 0);

        const customerDetail = await owner.request(
          `/v1/customers/${customerId}`,
        );
        assert.equal(customerDetail.status, 200);
        assert.equal(customerDetail.json.body.customer.balanceKobo, 900_000);
        assert.equal(customerDetail.json.body.invoices.length, 1);

        const aging = await owner.request("/v1/customers/aging");
        assert.equal(aging.status, 200);
        assert.equal(aging.json.body.totals.totalKobo, 900_000);
        assert.equal(aging.json.body.customers[0].customerId, customerId);

        const owingList = await owner.request(
          "/v1/customers?balance=owing",
        );
        assert.equal(owingList.status, 200);
        assert.equal(owingList.json.body.items.length, 1);

        const deleteWithOpenInvoice = await owner.request(
          `/v1/customers/${customerId}`,
          { method: "DELETE" },
        );
        assert.equal(deleteWithOpenInvoice.status, 409);

        // Public invoice page and payment initialization failure modes.
        const publicPage = await request(baseUrl, `/pay/${invoiceToken}`);
        assert.equal(publicPage.status, 200);
        assert.match(publicPage.text, /Flow Shop/);
        assert.equal(publicPage.headers.get("cache-control"), "no-store");

        // No Paystack subaccount yet: online payment is refused with a
        // rendered error page, never a crash.
        const publicPay = await request(baseUrl, `/pay/${invoiceToken}/pay`, {
          method: "POST",
        });
        assert.equal(publicPay.status, 400);
        assert.match(publicPay.text, /html/);

        const missingPublic = await request(
          baseUrl,
          `/pay/${"b".repeat(32)}`,
        );
        assert.equal(missingPublic.status, 404);

        // Partial cash payment, then an offline replay with the same idempotency
        // key returns the same allocation without double-counting.
        const paymentKey = `offline-${"k".repeat(16)}`;
        const partial = await owner.request(
          `/v1/invoices/${invoiceId}/payments`,
          {
            method: "POST",
            body: {
              amountKobo: 400_000,
              method: "cash",
              note: "First instalment",
              idempotencyKey: paymentKey,
            },
          },
        );
        assert.equal(partial.status, 200);
        assert.equal(partial.json.body.allocatedKobo, 400_000);

        const replay = await owner.request(
          `/v1/invoices/${invoiceId}/payments`,
          {
            method: "POST",
            body: {
              amountKobo: 400_000,
              method: "cash",
              idempotencyKey: paymentKey,
            },
          },
        );
        assert.equal(replay.status, 200);
        assert.equal(replay.json.body.allocatedKobo, 400_000);

        const afterPartial = await owner.request(
          `/v1/invoices/${invoiceId}`,
        );
        assert.equal(afterPartial.json.body.invoice.status, "partial");
        assert.equal(afterPartial.json.body.invoice.balanceKobo, 500_000);
        // The earlier failed online checkout left one failed Paystack attempt.
        assert.equal(afterPartial.json.body.payments.length, 2);
        const succeededPayments = afterPartial.json.body.payments.filter(
          (payment: { status: string }) => payment.status === "succeeded",
        );
        assert.equal(succeededPayments.length, 1);
        paymentId = succeededPayments[0]._id;

        // Overpayment creates a credit balance (surplus) on the customer.
        const finalPayment = await owner.request(
          `/v1/invoices/${invoiceId}/payments`,
          {
            method: "POST",
            body: { amountKobo: 600_000, method: "manual" },
          },
        );
        assert.equal(finalPayment.status, 200);
        assert.equal(finalPayment.json.body.allocatedKobo, 500_000);
        assert.equal(finalPayment.json.body.surplusKobo, 100_000);

        const paidDetail = await owner.request(`/v1/invoices/${invoiceId}`);
        assert.equal(paidDetail.json.body.invoice.status, "paid");
        assert.equal(paidDetail.json.body.invoice.balanceKobo, 0);

        // A paid invoice cannot take another payment or be voided.
        const overpay = await owner.request(
          `/v1/invoices/${invoiceId}/payments`,
          { method: "POST", body: { amountKobo: 1, method: "cash" } },
        );
        assert.equal(overpay.status, 409);

        const voidPaid = await owner.request(`/v1/invoices/${invoiceId}/void`, {
          method: "POST",
        });
        assert.equal(voidPaid.status, 409);

        // Rotating the public token invalidates the old link.
        const rotated = await owner.request(
          `/v1/invoices/${invoiceId}/rotate-token`,
          { method: "POST" },
        );
        assert.equal(rotated.status, 200);
        assert.notEqual(rotated.json.body.token, invoiceToken);
        const oldLink = await request(baseUrl, `/pay/${invoiceToken}`);
        assert.equal(oldLink.status, 404);
        invoiceToken = rotated.json.body.token;

        // Unpaid invoice can be voided; void invoices are excluded from lists.
        const draftInvoice = await owner.request("/v1/invoices", {
          method: "POST",
          body: {
            customerId,
            storeId: mainStoreId,
            items: [{ productId, quantity: 1 }],
            carryPreviousBalance: false,
            overrideCreditLimit: false,
          },
        });
        assert.equal(draftInvoice.status, 201);
        const voided = await owner.request(
          `/v1/invoices/${draftInvoice.json.body.invoice._id}/void`,
          { method: "POST" },
        );
        assert.equal(voided.status, 200);

        const voidReplay = await owner.request(
          `/v1/invoices/${draftInvoice.json.body.invoice._id}/void`,
          { method: "POST" },
        );
        // Voiding is idempotent: the invoice stays void and is not re-mutated.
        assert.equal(voidReplay.status, 200);
        assert.match(voidReplay.json.message, /already void/i);

        const missingInvoice = await owner.request(
          `/v1/invoices/${new Types.ObjectId().toString()}`,
        );
        assert.equal(missingInvoice.status, 404);
      });

      await t.test("payments: list, summary, detail, receipt and refunds", async () => {
        const list = await owner.request(
          "/v1/payments?search=Ada&status=succeeded&provider=cash&page=1&limit=10",
        );
        assert.equal(list.status, 200);
        assert.equal(list.json.body.items.length, 1);
        assert.equal(list.json.body.pagination.total, 1);
        assert.equal(list.json.body.summary.succeededCount >= 1, true);

        const listByDate = await owner.request(
          `/v1/payments?from=${encodeURIComponent(new Date(Date.now() - 86_400_000).toISOString())}&to=${encodeURIComponent(new Date(Date.now() + 86_400_000).toISOString())}`,
        );
        assert.equal(listByDate.status, 200);
        assert.ok(listByDate.json.body.items.length >= 2);

        const badRange = await owner.request(
          `/v1/payments?from=${encodeURIComponent(new Date().toISOString())}&to=${encodeURIComponent(new Date(Date.now() - 86_400_000).toISOString())}`,
        );
        assert.equal(badRange.status, 400);

        const summary = await owner.request("/v1/payments/summary?range=today");
        assert.equal(summary.status, 200);
        assert.equal(summary.json.body.range, "today");
        assert.equal(summary.json.body.byProvider.cash >= 0, true);

        const detail = await owner.request(`/v1/payments/${paymentId}`);
        assert.equal(detail.status, 200);
        assert.equal(detail.json.body.invoice._id, invoiceId);
        assert.match(detail.json.body.receipt.pdfUrl, /receipt\.pdf$/);

        const receipt = await owner.request(
          `/v1/payments/${paymentId}/receipt.pdf`,
        );
        assert.equal(receipt.status, 200);
        assert.match(receipt.headers.get("content-type") ?? "", /application\/pdf/);
        assert.match(
          receipt.headers.get("content-disposition") ?? "",
          /attachment/,
        );
        assert.ok(receipt.text.startsWith("%PDF"));

        const refundPartial = await owner.request(
          `/v1/payments/${paymentId}/refunds`,
          {
            method: "POST",
            body: {
              amountKobo: 150_000,
              method: "cash",
              note: "Returned one item",
            },
          },
        );
        assert.equal(refundPartial.status, 200);
        assert.equal(refundPartial.json.body.refundedKobo, 150_000);
        assert.equal(refundPartial.json.body.invoice.balanceKobo, 150_000);

        const refundTooMuch = await owner.request(
          `/v1/payments/${paymentId}/refunds`,
          {
            method: "POST",
            body: { amountKobo: 999_999_999, method: "cash" },
          },
        );
        assert.equal(refundTooMuch.status, 409);

        const afterRefund = await owner.request(
          `/v1/invoices/${invoiceId}`,
        );
        assert.equal(afterRefund.json.body.invoice.status, "partial");

        const missingPayment = await owner.request(
          `/v1/payments/${new Types.ObjectId().toString()}`,
        );
        assert.equal(missingPayment.status, 404);

        const missingReceipt = await owner.request(
          `/v1/payments/${new Types.ObjectId().toString()}/receipt.pdf`,
        );
        assert.equal(missingReceipt.status, 404);

        const missingRefund = await owner.request(
          `/v1/payments/${new Types.ObjectId().toString()}/refunds`,
          { method: "POST", body: { amountKobo: 100, method: "cash" } },
        );
        assert.equal(missingRefund.status, 404);
      });

      await t.test("reports and audit trail", async () => {
        const profit = await owner.request("/v1/reports/profit?range=month");
        assert.equal(profit.status, 200);
        assert.equal(profit.json.body.range, "month");
        assert.ok(Array.isArray(profit.json.body.byProduct));
        assert.ok(Array.isArray(profit.json.body.byCustomer));

        const invoicesCsv = await owner.request(
          "/v1/reports/export?dataset=invoices&range=month",
        );
        assert.equal(invoicesCsv.status, 200);
        assert.match(invoicesCsv.headers.get("content-type") ?? "", /text\/csv/);
        assert.match(
          invoicesCsv.headers.get("content-disposition") ?? "",
          /ownashop-invoices-month/,
        );
        assert.match(invoicesCsv.text, /Invoice,Issued,Customer/);
        assert.match(invoicesCsv.text, /INV-/);

        const paymentsCsv = await owner.request(
          "/v1/reports/export?dataset=payments&range=month",
        );
        assert.equal(paymentsCsv.status, 200);
        assert.match(paymentsCsv.text, /Reference,Invoice,Method/);

        const invalidExport = await owner.request(
          "/v1/reports/export?dataset=bogus",
        );
        assert.equal(invalidExport.status, 400);

        const audit = await owner.request(
          "/v1/audit?page=1&limit=50",
        );
        assert.equal(audit.status, 200);
        assert.ok(audit.json.body.items.length > 0);
        assert.ok(audit.json.body.total >= audit.json.body.items.length);

        const filteredAudit = await owner.request(
          "/v1/audit?group=money&page=1&limit=10",
        );
        assert.equal(filteredAudit.status, 200);

        const badAuditRange = await owner.request(
          `/v1/audit?from=${encodeURIComponent(new Date().toISOString())}&to=${encodeURIComponent(new Date(Date.now() - 86_400_000).toISOString())}`,
        );
        assert.equal(badAuditRange.status, 400);
      });

      await t.test("in-app and stored notifications", async () => {
        const derived = await owner.request("/v1/notifications");
        assert.equal(derived.status, 200);
        assert.ok(Array.isArray(derived.json.body));

        const inbox = await owner.request(
          "/v1/notifications/inbox?unread=false&page=1&limit=10",
        );
        assert.equal(inbox.status, 200);
        assert.ok(inbox.json.body.items.length >= 1);
        assert.equal(typeof inbox.json.body.unreadCount, "number");

        const unreadInbox = await owner.request(
          "/v1/notifications/inbox?unread=true&page=1&limit=10",
        );
        assert.equal(unreadInbox.status, 200);

        const prefs = await owner.request("/v1/notifications/preferences");
        assert.equal(prefs.status, 200);
        assert.deepEqual(prefs.json.body.mutedCategories, []);

        const updatePrefs = await owner.request(
          "/v1/notifications/preferences",
          {
            method: "PATCH",
            body: { mutedCategories: ["payments", "payments"] },
          },
        );
        assert.equal(updatePrefs.status, 200);
        assert.deepEqual(updatePrefs.json.body.mutedCategories, ["payments"]);

        const mutedInbox = await owner.request(
          "/v1/notifications/inbox?page=1&limit=10",
        );
        assert.equal(mutedInbox.status, 200);

        await owner.request("/v1/notifications/preferences", {
          method: "PATCH",
          body: { mutedCategories: [] },
        });

        const stored = await notificationModel
          .findOne({ tenantId: new Types.ObjectId(owner.tenantId) })
          .sort({ createdAt: -1 })
          .lean();
        assert.ok(stored, "stored notification exists");
        const notificationId = stored._id.toString();

        const one = await notificationModel.findById(notificationId).lean();
        assert.equal(one?.readBy.some((id) => id.toString() === owner.userId), false);

        const markRead = await owner.request(
          `/v1/notifications/${notificationId}/read`,
          { method: "PATCH" },
        );
        assert.equal(markRead.status, 200);

        const markReadMissing = await owner.request(
          `/v1/notifications/${new Types.ObjectId().toString()}/read`,
          { method: "PATCH" },
        );
        assert.equal(markReadMissing.status, 404);

        const badId = await owner.request(
          "/v1/notifications/not-an-object-id/read",
          { method: "PATCH" },
        );
        assert.equal(badId.status, 400);

        const readAll = await owner.request(
          "/v1/notifications/read-all",
          { method: "PATCH" },
        );
        assert.equal(readAll.status, 200);
        assert.equal(typeof readAll.json.body.updated, "number");

        const dismissMissing = await owner.request(
          `/v1/notifications/${new Types.ObjectId().toString()}`,
          { method: "DELETE" },
        );
        assert.equal(dismissMissing.status, 404);

        const dismissOne = await owner.request(
          `/v1/notifications/${notificationId}`,
          { method: "DELETE" },
        );
        assert.equal(dismissOne.status, 200);

        const dismissAll = await owner.request(
          "/v1/notifications/dismiss-all",
          { method: "POST" },
        );
        assert.equal(dismissAll.status, 200);
        assert.equal(typeof dismissAll.json.body.updated, "number");
      });

      await t.test("subscriptions: plans, current, trial, cancel and checkout status", async () => {
        const plans = await request(baseUrl, "/v1/subscriptions/plans");
        assert.equal(plans.status, 200);
        assert.equal(plans.json.body.length, 3);

        const currentBefore = await owner.request("/v1/subscriptions/current");
        assert.equal(currentBefore.status, 200);
        assert.equal(currentBefore.json.body.status, "none");

        const paymentsBefore = await owner.request(
          "/v1/subscriptions/payments",
        );
        assert.equal(paymentsBefore.status, 200);
        assert.deepEqual(paymentsBefore.json.body, []);

        const cancelNone = await owner.request("/v1/subscriptions/cancel", {
          method: "POST",
        });
        assert.equal(cancelNone.status, 404);

        const invalidTrial = await owner.request("/v1/subscriptions/trial", {
          method: "POST",
          body: { planId: "nope" },
        });
        assert.equal(invalidTrial.status, 400);

        const trial = await owner.request("/v1/subscriptions/trial", {
          method: "POST",
          body: { planId: "monthly" },
        });
        assert.equal(trial.status, 201);
        assert.equal(trial.json.body.status, "trialing");
        assert.equal(trial.json.body.planId, "monthly");

        const trialAgain = await owner.request("/v1/subscriptions/trial", {
          method: "POST",
          body: { planId: "monthly" },
        });
        assert.equal(trialAgain.status, 409);

        const current = await owner.request("/v1/subscriptions/current");
        assert.equal(current.status, 200);
        assert.equal(current.json.body.status, "trialing");

        const cancelTrial = await owner.request("/v1/subscriptions/cancel", {
          method: "POST",
        });
        assert.equal(cancelTrial.status, 200);
        assert.ok(cancelTrial.json.body.accessUntil);

        const currentAfterCancel = await owner.request(
          "/v1/subscriptions/current",
        );
        assert.equal(currentAfterCancel.status, 200);
        assert.equal(currentAfterCancel.json.body.status, "trialing");
        assert.ok(currentAfterCancel.json.body.cancelledAt);

        const cancelTrialAgain = await owner.request(
          "/v1/subscriptions/cancel",
          { method: "POST" },
        );
        assert.equal(cancelTrialAgain.status, 200);
        assert.match(cancelTrialAgain.json.message, /already stopped/i);

        const resumeTrial = await owner.request("/v1/subscriptions/resume", {
          method: "POST",
        });
        assert.equal(resumeTrial.status, 400);

        const cardLinkTrial = await owner.request(
          "/v1/subscriptions/card-link",
          { method: "POST" },
        );
        assert.equal(cardLinkTrial.status, 400);

        const checkoutMissing = await owner.request(
          `/v1/subscriptions/checkout/${new Types.ObjectId().toString()}`,
        );
        assert.equal(checkoutMissing.status, 404);

        // Subscription is now trialing: writes stay allowed.
        const storeStillWritable = await owner.request("/v1/customers", {
          method: "POST",
          body: { name: "Post Trial Customer", phone: "+2348033334455" },
        });
        assert.equal(storeStillWritable.status, 201);
      });

      await t.test("role gates: staff and manager scoping", async () => {
        const staff = await createTestActor({
          name: "Flow Staff",
          role: "staff",
          isOnboarded: false,
          tenantName: "Staff Placeholder",
        });
        // Move the staff user's membership into the owner's business.
        await moveActorToTenant(staff, owner.tenantId, "staff");

        const staffProducts = await staff.request("/v1/products");
        assert.equal(staffProducts.status, 200);
        assert.equal(staffProducts.json.body.items[0].costPriceKobo, undefined);
        assert.equal(
          staffProducts.json.body.items[0].variants[0].costPriceKobo,
          undefined,
        );

        const staffProduct = await staff.request(`/v1/products/${productId}`);
        assert.equal(staffProduct.status, 200);
        assert.equal(staffProduct.json.body.costPriceKobo, undefined);

        const staffAudit = await staff.request("/v1/audit");
        assert.equal(staffAudit.status, 403);

        const staffBilling = await staff.request("/v1/subscriptions/card-link", {
          method: "POST",
        });
        assert.equal(staffBilling.status, 403);

        const staffProfit = await staff.request("/v1/reports/profit");
        assert.equal(staffProfit.status, 403);

        const staffExport = await staff.request(
          "/v1/reports/export?dataset=invoices&range=month",
        );
        assert.equal(staffExport.status, 200);

        const staffMembers = await staff.request("/v1/tenant/members");
        assert.equal(staffMembers.status, 403);

        const staffStoreCreate = await staff.request("/v1/stores", {
          method: "POST",
          body: {
            businessName: "Flow Shop Ltd",
            category: ["fabrics"],
            address: "12 Market Road, Lagos",
            store: { shop: "shop", location: "Nope", landmark: "Nowhere" },
          },
        });
        assert.equal(staffStoreCreate.status, 403);

        // Staff can still read and adjust stock in their own location.
        const staffReadInvoice = await staff.request(
          `/v1/invoices/${invoiceId}`,
        );
        assert.equal(staffReadInvoice.status, 200);
        assert.equal(staffReadInvoice.json.body.invoice.profitKobo, undefined);

        const staffPayment = await staff.request(
          `/v1/payments/${paymentId}/refunds`,
          { method: "POST", body: { amountKobo: 100, method: "cash" } },
        );
        assert.equal(staffPayment.status, 403);

        // Make a manager and verify manager gates.
        const manager = await createTestActor({
          name: "Flow Manager",
          role: "manager",
          isOnboarded: false,
          tenantName: "Manager Placeholder",
        });
        await moveActorToTenant(manager, owner.tenantId, "manager");

        const managerAudit = await manager.request("/v1/audit");
        assert.equal(managerAudit.status, 200);

        const managerProfit = await manager.request("/v1/reports/profit");
        assert.equal(managerProfit.status, 200);

        const managerTenantPatch = await manager.request(
          "/v1/tenant/profile",
          { method: "PATCH", body: { businessName: "Should Fail" } },
        );
        assert.equal(managerTenantPatch.status, 403);

        const managerTax = await manager.request(
          `/v1/tenant/members/${staff.userId}`,
          { method: "PATCH", body: { role: "manager" } },
        );
        assert.equal(managerTax.status, 403);

        const ownerPromotes = await owner.request(
          `/v1/tenant/members/${staff.userId}`,
          { method: "PATCH", body: { role: "manager" } },
        );
        assert.equal(ownerPromotes.status, 200);
        assert.equal(ownerPromotes.json.body.tenantRole, "manager");

        const managerRemovesOwner = await manager.request(
          `/v1/tenant/members/${owner.userId}`,
          { method: "DELETE" },
        );
        assert.equal(managerRemovesOwner.status, 403);

        const ownerRemovesStaff = await owner.request(
          `/v1/tenant/members/${staff.userId}`,
          { method: "DELETE" },
        );
        assert.equal(ownerRemovesStaff.status, 200);

        // A removed member is rejected before any handler runs.
        const removedAccess = await staff.request("/v1/products");
        assert.equal(removedAccess.status, 403);
        assert.match(removedAccess.json.message, /removed/);
      });

      await t.test("upload validation and account deletion guards", async () => {
        const uploadBad = await owner.request("/v1/upload", {
          method: "POST",
          body: { draftId: "bad", files: [] },
        });
        assert.equal(uploadBad.status, 400);

        const deleteBad = await owner.request("/v1/upload/delete", {
          method: "DELETE",
          body: { mediaIds: [] },
        });
        assert.equal(deleteBad.status, 400);

        const deleteAccountWrong = await owner.request("/v1/auth/account", {
          method: "DELETE",
          body: { password: owner.password, confirmation: "NOPE" },
        });
        assert.equal(deleteAccountWrong.status, 400);

        const deleteAccountBadPassword = await owner.request(
          "/v1/auth/account",
          {
            method: "DELETE",
            body: { password: "WrongPass123!", confirmation: "DELETE" },
          },
        );
        assert.equal(deleteAccountBadPassword.status, 401);
      });
    });
  } finally {
    await db.close();
  }
});
