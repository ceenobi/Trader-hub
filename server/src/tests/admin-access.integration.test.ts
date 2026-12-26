import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Types } from "mongoose";
import { test } from "node:test";
import { connectTestDb } from "./test-db.js";

const base32Decode = (input: string): Buffer => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of input.toUpperCase().replace(/=+$/, "")) {
    const index = alphabet.indexOf(char);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
};

const totpCode = (uri: string): string => {
  const secret = new URL(uri).searchParams.get("secret");
  assert.ok(secret, "totp URI must include a secret");
  const counter = Math.floor(Date.now() / 30_000);
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(Math.floor(counter / 0x1_0000_0000), 0);
  buffer.writeUInt32BE(counter >>> 0, 4);
  const digest = createHmac("sha1", base32Decode(secret))
    .update(buffer)
    .digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const value = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return value.toString().padStart(6, "0");
};

const mergeCookies = (existing: string, setCookies: string[]): string => {
  const jar = new Map<string, string>();
  for (const entry of existing.split("; ")) {
    if (!entry) continue;
    const index = entry.indexOf("=");
    jar.set(entry.slice(0, index), entry);
  }
  for (const entry of setCookies) {
    const pair = entry.split(";")[0];
    const index = pair.indexOf("=");
    jar.set(pair.slice(0, index), pair);
  }
  return [...jar.values()].join("; ");
};

/**
 * The admin boundary is enforced server-side from fresh DB state: role,
 * suspension, absence of any tenant membership, and enrolled 2FA. The same
 * test covers the staff-only account-deletion rejection and the separation
 * between full tenant suspension and paused online payments.
 */
test("admin access: fresh capability gate, staff 2FA enrollment, and suspension boundaries", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      {
        createTestActor,
        createTestStaffActor,
        request,
        withServer,
      },
      { default: authUserModel },
      { default: tenantModel },
      { default: AuditLog },
      { default: authSessionModel },
      { default: invoiceModel },
      {
        ADMIN_2FA_REQUIRED_CODE,
        ADMIN_2FA_REQUIRED_MESSAGE,
        ADMIN_ACCESS_DENIED_MESSAGE,
        BLOCKED_SIGN_IN_MESSAGE,
      },
      { suspendTenantService, restoreTenantService },
      { createInvoiceToken, invoiceTokenHash },
      { getPublicInvoiceService },
    ] = await Promise.all([
      import("./http-harness.js"),
      import("../models/auth-user.model.js"),
      import("../models/tenant.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/auth-session.model.js"),
      import("../models/invoice.model.js"),
      import("../libs/auth-messages.js"),
      import("../services/tenant-suspension.service.js"),
      import("../libs/invoice-token.js"),
      import("../services/invoice-payment.service.js"),
    ]);

    await withServer(async (baseUrl) => {
      // --- Route boundary and cache headers ------------------------------
      const anonymous = await request(baseUrl, "/v1/admin/overview");
      assert.equal(anonymous.status, 401);
      assert.equal(anonymous.headers.get("cache-control"), "no-store");
      const anonymousUsers = await request(baseUrl, "/v1/auth/users");
      assert.equal(anonymousUsers.status, 401);
      assert.equal(anonymousUsers.headers.get("cache-control"), "no-store");

      // A trader cannot reach admin routes.
      const trader = await createTestActor({ tenantName: "Trader Shop" });
      for (const path of [
        "/v1/admin/overview",
        "/v1/admin/businesses",
        "/v1/admin/operations",
        "/v1/auth/users",
      ]) {
        const denied = await trader.request(path);
        assert.equal(denied.status, 403, `${path} must deny traders`);
        assert.equal(denied.json.message, ADMIN_ACCESS_DENIED_MESSAGE);
        assert.equal(denied.headers.get("cache-control"), "no-store");
      }

      // Promoting a tenant member's role in the user row does not grant
      // admin access: any member row disqualifies a staff account.
      const traderObjectId = new Types.ObjectId(trader.userId);

      // The admin portal login refuses a trader before Better Auth creates a
      // session: the correct password gets an explicit 403 and no cookie,
      // while a wrong password stays a generic 401.
      const traderSessionsBefore = await authSessionModel.countDocuments({
        userId: traderObjectId,
      });
      const traderAdminLogin = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: {
          identifier: trader.email,
          password: trader.password,
          portal: "admin",
        },
      });
      assert.equal(traderAdminLogin.status, 403);
      assert.equal(traderAdminLogin.json.message, ADMIN_ACCESS_DENIED_MESSAGE);
      assert.equal(
        traderAdminLogin.headers
          .getSetCookie()
          .some((entry) => entry.includes("session_token")),
        false,
        "non-staff admin login must not set a session cookie",
      );
      assert.equal(
        await authSessionModel.countDocuments({ userId: traderObjectId }),
        traderSessionsBefore,
        "non-staff admin login must not create a session row",
      );
      const traderAdminWrongPassword = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: {
          identifier: trader.email,
          password: "WrongPass123!",
          portal: "admin",
        },
      });
      assert.equal(traderAdminWrongPassword.status, 401);
      assert.equal(
        traderAdminWrongPassword.json.message,
        "Invalid email, phone, or password",
      );

      await authUserModel.updateOne(
        { _id: traderObjectId },
        { $set: { role: "admin", twoFactorEnabled: true } },
      );
      const promotedMember = await trader.request("/v1/admin/overview");
      assert.equal(promotedMember.status, 403);
      assert.equal(promotedMember.json.message, ADMIN_ACCESS_DENIED_MESSAGE);
      const promotedAdminLogin = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: {
          identifier: trader.email,
          password: trader.password,
          portal: "admin",
        },
      });
      assert.equal(promotedAdminLogin.status, 403);
      assert.equal(promotedAdminLogin.json.message, ADMIN_ACCESS_DENIED_MESSAGE);
      await authUserModel.updateOne(
        { _id: traderObjectId },
        { $set: { role: "user", twoFactorEnabled: false } },
      );

      // Staff without 2FA hit the explicit gate and no admin data or audit
      // row is produced. An eligible staff account can use the same admin
      // portal login marker to sign in.
      const staffWithout2fa = await createTestStaffActor({
        role: "admin",
        twoFactorEnabled: false,
      });
      const staffAdminLogin = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: {
          identifier: staffWithout2fa.email,
          password: staffWithout2fa.password,
          portal: "admin",
        },
      });
      assert.equal(staffAdminLogin.status, 200);
      assert.equal(
        staffAdminLogin.json.body.user.email,
        staffWithout2fa.email,
      );
      assert.ok(
        staffAdminLogin.headers
          .getSetCookie()
          .some((entry) => entry.includes("session_token")),
      );
      const gate = await staffWithout2fa.request("/v1/admin/overview");
      assert.equal(gate.status, 403);
      assert.equal(gate.json.message, ADMIN_2FA_REQUIRED_MESSAGE);
      assert.equal(gate.json.details?.code, ADMIN_2FA_REQUIRED_CODE);
      assert.equal(gate.headers.get("cache-control"), "no-store");
      assert.equal(
        await AuditLog.countDocuments({
          actorId: new Types.ObjectId(staffWithout2fa.userId),
          action: "admin_overview_viewed",
        }),
        0,
      );
      const usersGate = await staffWithout2fa.request("/v1/auth/users");
      assert.equal(usersGate.status, 403);
      assert.equal(usersGate.json.details?.code, ADMIN_2FA_REQUIRED_CODE);

      // Suspended staff are blocked by fresh session verification.
      const suspendedStaff = await createTestStaffActor({
        role: "admin",
        twoFactorEnabled: true,
      });
      await authUserModel.updateOne(
        { _id: new Types.ObjectId(suspendedStaff.userId) },
        { $set: { isSuspended: true } },
      );
      const blockedStaff = await suspendedStaff.request("/v1/admin/overview");
      assert.equal(blockedStaff.status, 403);
      assert.equal(blockedStaff.headers.get("cache-control"), "no-store");

      // Enrolling 2FA through the existing endpoints unlocks the admin gate.
      const enable = await staffWithout2fa.request("/v1/auth/2fa/enable", {
        method: "POST",
        body: { password: staffWithout2fa.password },
      });
      assert.equal(enable.status, 200);
      assert.match(enable.json.body.totpURI, /^otpauth:\/\//);
      assert.ok(Array.isArray(enable.json.body.backupCodes));
      assert.ok(enable.json.body.backupCodes.length >= 1);

      // Not enabled until confirmed.
      const stillGated = await staffWithout2fa.request("/v1/admin/overview");
      assert.equal(stillGated.status, 403);
      assert.equal(stillGated.json.details?.code, ADMIN_2FA_REQUIRED_CODE);

      const confirmBad = await staffWithout2fa.request("/v1/auth/2fa/confirm", {
        method: "POST",
        body: { code: "000000" },
      });
      assert.equal(confirmBad.status, 400);

      const confirm = await staffWithout2fa.request("/v1/auth/2fa/confirm", {
        method: "POST",
        body: { code: totpCode(enable.json.body.totpURI) },
      });
      assert.equal(confirm.status, 200);
      const enrolledCookie = mergeCookies(
        staffWithout2fa.cookie,
        confirm.headers.getSetCookie(),
      );
      const enrolledMe = await request(baseUrl, "/v1/auth/me", {
        cookie: enrolledCookie,
      });
      assert.equal(enrolledMe.status, 200);
      assert.equal(enrolledMe.json.body.twoFactorEnabled, true);

      const enrolledOverview = await request(baseUrl, "/v1/admin/overview", {
        cookie: enrolledCookie,
      });
      assert.equal(enrolledOverview.status, 200);
      assert.equal(enrolledOverview.headers.get("cache-control"), "no-store");
      const enrolledAudit = await AuditLog.findOne({
        actorId: new Types.ObjectId(staffWithout2fa.userId),
        action: "admin_overview_viewed",
      }).lean();
      assert.ok(enrolledAudit);
      assert.equal(enrolledAudit.actorRole, "admin");
      assert.equal(enrolledAudit.tenantId, null);
      assert.equal(enrolledAudit.targetType, "platform");
      assert.deepEqual(enrolledAudit.metadata, {
        alerts: enrolledOverview.json.body.alerts.length,
      });

      // --- Read-only surface, audit-on-success, validated queries ---------
      const superAdmin = await createTestStaffActor({
        role: "super_admin",
        twoFactorEnabled: true,
      });

      const overviewFirst = await superAdmin.request("/v1/admin/overview");
      assert.equal(overviewFirst.status, 200);
      assert.equal(overviewFirst.headers.get("cache-control"), "no-store");
      assert.equal(typeof overviewFirst.json.body.generatedAt, "string");
      const overviewRows = await AuditLog.find({
        actorId: new Types.ObjectId(superAdmin.userId),
        action: "admin_overview_viewed",
      }).lean();
      assert.equal(overviewRows.length, 1);
      assert.equal(overviewRows[0].actorRole, "super_admin");
      assert.equal(overviewRows[0].tenantId, null);
      assert.deepEqual(overviewRows[0].metadata, {
        alerts: overviewFirst.json.body.alerts.length,
      });

      await superAdmin.request("/v1/admin/overview");
      assert.equal(
        await AuditLog.countDocuments({
          actorId: new Types.ObjectId(superAdmin.userId),
          action: "admin_overview_viewed",
        }),
        2,
      );

      // Unknown query parameters and invalid paging are rejected before the
      // controller, so no additional audit row is written.
      const overviewRowCount = await AuditLog.countDocuments({
        action: "admin_overview_viewed",
      });
      const unknownQuery = await superAdmin.request("/v1/admin/overview?foo=1");
      assert.equal(unknownQuery.status, 400);
      assert.equal(
        await AuditLog.countDocuments({ action: "admin_overview_viewed" }),
        overviewRowCount,
      );
      assert.equal((await superAdmin.request("/v1/admin/businesses?page=0")).status, 400);
      assert.equal((await superAdmin.request("/v1/admin/businesses?limit=101")).status, 400);
      assert.equal((await superAdmin.request("/v1/admin/audit?action=not_real")).status, 400);
      assert.equal(
        (await superAdmin.request("/v1/admin/businesses/not-an-object-id")).status,
        400,
      );
      assert.equal(
        (
          await superAdmin.request(
            "/v1/admin/webhook-events?outcome=not-real",
          )
        ).status,
        400,
      );

      // The search term is present in the query but never in audit metadata.
      const searched = await superAdmin.request(
        `/v1/admin/businesses?search=${encodeURIComponent("Trader Shop Secret")}&status=active&limit=5`,
      );
      assert.equal(searched.status, 200);
      const listAudit = await AuditLog.findOne({
        action: "admin_businesses_listed",
        actorId: new Types.ObjectId(superAdmin.userId),
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(listAudit);
      assert.deepEqual(listAudit.metadata, {
        page: 1,
        limit: 5,
        rows: searched.json.body.items.length,
        total: searched.json.body.total,
        hasSearch: true,
        status: "active",
      });
      assert.equal(
        JSON.stringify(listAudit.metadata).includes("Trader Shop Secret"),
        false,
      );

      // Only the four Phase 2 control POSTs are routed; every other non-GET
      // admin method stays unrouted.
      const auditCountBeforeMutation = await AuditLog.countDocuments({});
      const postOverview = await request(baseUrl, "/v1/admin/overview", {
        method: "POST",
        cookie: superAdmin.cookie,
        body: {},
      });
      assert.equal(postOverview.status, 404);
      const deleteBusiness = await request(
        baseUrl,
        `/v1/admin/businesses/${trader.tenantId}`,
        { method: "DELETE", cookie: superAdmin.cookie },
      );
      assert.equal(deleteBusiness.status, 404);
      assert.equal(await AuditLog.countDocuments({}), auditCountBeforeMutation);

      // --- Staff cannot self-delete through the trader endpoint -----------
      const selfDelete = await superAdmin.request("/v1/auth/account", {
        method: "DELETE",
        body: { password: superAdmin.password, confirmation: "DELETE" },
      });
      assert.equal(selfDelete.status, 403);
      assert.match(selfDelete.json.message, /cannot be deleted/i);
      assert.ok(
        await authUserModel.exists({
          _id: new Types.ObjectId(superAdmin.userId),
        }),
      );

      // --- Suspension vs paused online payments ---------------------------
      const suspendedResult = await suspendTenantService({
        tenantId: "not-an-id",
        reason: "Valid reason",
        actor: { actorId: superAdmin.userId, actorRole: "super_admin" },
      });
      assert.deepEqual(suspendedResult, {
        success: false,
        status: 404,
        message: "Business not found.",
      });
      const missingTenant = await suspendTenantService({
        tenantId: new Types.ObjectId().toString(),
        reason: "Valid reason",
        actor: { actorId: superAdmin.userId, actorRole: "super_admin" },
      });
      assert.equal(missingTenant.success, false);
      assert.equal(missingTenant.success ? 0 : missingTenant.status, 404);

      const pausedActor = await createTestActor({ tenantName: "Paused Shop" });
      const pausedTenant = await tenantModel.findById(pausedActor.tenantId);
      assert.ok(pausedTenant);
      const pausedAt = new Date("2026-03-01T09:00:00.000Z");
      pausedTenant.paymentsSuspendedAt = pausedAt;
      pausedTenant.paymentsSuspendedReason = "Chargeback limit reached";
      await pausedTenant.save();

      // Paused online payments do not block sign-in or app access.
      const loginWhilePaused = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: {
          identifier: pausedActor.email,
          password: pausedActor.password,
        },
      });
      assert.equal(loginWhilePaused.status, 200);
      const meWhilePaused = await pausedActor.request("/v1/auth/me");
      assert.equal(meWhilePaused.status, 200);

      // Seed an issued invoice to observe the public page behavior.
      const invoiceId = new Types.ObjectId();
      const invoiceToken = createInvoiceToken(invoiceId.toString(), 0);
      await invoiceModel.collection.insertOne({
        _id: invoiceId,
        tenantId: new Types.ObjectId(pausedActor.tenantId),
        storeId: new Types.ObjectId(),
        number: "INV-PAUSED-1",
        tokenHash: invoiceTokenHash(invoiceToken),
        tokenVersion: 0,
        customerSnapshot: {
          name: "Paused Buyer",
          phone: "+2348000000000",
        },
        items: [
          {
            productId: new Types.ObjectId(),
            name: "Test item",
            quantity: 1,
            catalogueUnitPriceKobo: 100_000,
            unitPriceKobo: 100_000,
            lineTotalKobo: 100_000,
          },
        ],
        subtotalKobo: 100_000,
        carriedBalanceKobo: 0,
        carriedOutKobo: 0,
        discountKobo: 0,
        totalKobo: 100_000,
        amountPaidKobo: 0,
        balanceKobo: 100_000,
        status: "sent",
        createdBy: new Types.ObjectId(pausedActor.userId),
        events: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const publicPageWhilePaused =
        await getPublicInvoiceService(invoiceToken);
      assert.ok(publicPageWhilePaused, "paused payments still render the bill");
      assert.equal(publicPageWhilePaused?.number, "INV-PAUSED-1");
      assert.equal(
        publicPageWhilePaused?.onlinePaymentEnabled,
        false,
        "paused payments fall back to bank transfer",
      );

      const invalidReason = await suspendTenantService({
        tenantId: pausedActor.tenantId,
        reason: "   ",
        actor: { actorId: superAdmin.userId, actorRole: "super_admin" },
      });
      assert.equal(invalidReason.success, false);
      assert.equal(invalidReason.success ? 0 : invalidReason.status, 400);

      const suspended = await suspendTenantService({
        tenantId: pausedActor.tenantId,
        reason: "Chargeback fraud review",
        actor: { actorId: superAdmin.userId, actorRole: "super_admin" },
      });
      assert.deepEqual(suspended, { success: true, changed: true });

      const suspendedTenant = await tenantModel
        .findById(pausedActor.tenantId)
        .lean();
      assert.ok(suspendedTenant?.suspendedAt);
      assert.equal(suspendedTenant?.suspendedReason, "Chargeback fraud review");
      assert.equal(
        suspendedTenant?.suspendedBy?.toString(),
        superAdmin.userId,
      );
      // Suspension is additive: it leaves the payments pause untouched.
      assert.equal(
        suspendedTenant?.paymentsSuspendedAt?.toISOString(),
        pausedAt.toISOString(),
      );
      assert.equal(
        suspendedTenant?.paymentsSuspendedReason,
        "Chargeback limit reached",
      );

      // All tenant sessions are revoked and sign-in is blocked through both
      // our login endpoint and Better Auth's own handler.
      assert.equal(
        await authSessionModel.countDocuments({
          userId: new Types.ObjectId(pausedActor.userId),
        }),
        0,
      );
      assert.equal((await pausedActor.request("/v1/auth/me")).status, 401);
      const loginBlocked = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: {
          identifier: pausedActor.email,
          password: pausedActor.password,
        },
      });
      assert.equal(loginBlocked.status, 403);
      assert.equal(loginBlocked.json.message, BLOCKED_SIGN_IN_MESSAGE);
      const directBlocked = await request(
        baseUrl,
        "/api/auth/sign-in/email",
        {
          method: "POST",
          body: { email: pausedActor.email, password: pausedActor.password },
        },
      );
      assert.equal(directBlocked.status, 403);

      // Public invoice page is indistinguishable from an unknown token.
      assert.equal(await getPublicInvoiceService(invoiceToken), null);

      const suspendAudit = await AuditLog.find({
        tenantId: new Types.ObjectId(pausedActor.tenantId),
        action: "business_suspended",
      }).lean();
      assert.equal(suspendAudit.length, 1);
      assert.equal(suspendAudit[0].actorRole, "super_admin");
      assert.equal(
        suspendAudit[0].actorId?.toString(),
        superAdmin.userId,
      );
      assert.deepEqual(suspendAudit[0].metadata, {
        reason: "Chargeback fraud review",
      });

      // Idempotent while already suspended: no second audit row.
      const suspendedAgain = await suspendTenantService({
        tenantId: pausedActor.tenantId,
        reason: "Another reason",
        actor: { actorId: superAdmin.userId, actorRole: "super_admin" },
      });
      assert.deepEqual(suspendedAgain, { success: true, changed: false });
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(pausedActor.tenantId),
          action: "business_suspended",
        }),
        1,
      );

      const restored = await restoreTenantService({
        tenantId: pausedActor.tenantId,
        actor: { actorId: superAdmin.userId, actorRole: "super_admin" },
      });
      assert.deepEqual(restored, { success: true, changed: true });

      const restoredTenant = await tenantModel
        .findById(pausedActor.tenantId)
        .lean();
      assert.equal(restoredTenant?.suspendedAt, undefined);
      assert.equal(restoredTenant?.suspendedReason, undefined);
      assert.equal(restoredTenant?.suspendedBy, undefined);
      // Restore does not touch the separate online-payments pause.
      assert.equal(
        restoredTenant?.paymentsSuspendedAt?.toISOString(),
        pausedAt.toISOString(),
      );
      assert.equal(
        restoredTenant?.paymentsSuspendedReason,
        "Chargeback limit reached",
      );

      const loginRestored = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: {
          identifier: pausedActor.email,
          password: pausedActor.password,
        },
      });
      assert.equal(loginRestored.status, 200);
      const publicPageRestored = await getPublicInvoiceService(invoiceToken);
      assert.ok(publicPageRestored);
      assert.equal(publicPageRestored?.onlinePaymentEnabled, false);

      const restoreAudit = await AuditLog.find({
        tenantId: new Types.ObjectId(pausedActor.tenantId),
        action: "business_restored",
      }).lean();
      assert.equal(restoreAudit.length, 1);
      assert.equal(restoreAudit[0].actorRole, "super_admin");

      // Restoring an already active business is a no-op.
      const restoredAgain = await restoreTenantService({
        tenantId: pausedActor.tenantId,
        actor: { actorId: superAdmin.userId, actorRole: "super_admin" },
      });
      assert.deepEqual(restoredAgain, { success: true, changed: false });
    });
  } finally {
    await db.close();
  }
});
