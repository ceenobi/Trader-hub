import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

test("HTTP core: health, auth routes, sessions, cron gates, webhooks and 404s", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const { createTestActor, createTestStaffActor, request, withServer } =
      await import("./http-harness.js");
    const [
      { default: tenantModel },
      { default: memberModel },
      { default: authUserModel },
      { env },
    ] = await Promise.all([
      import("../models/tenant.model.js"),
      import("../models/member.model.js"),
      import("../models/auth-user.model.js"),
      import("../config/keys.js"),
    ]);

    await withServer(async (baseUrl) => {
      // Root probes get a simple 200 instead of a logged 404.
      const root = await request(baseUrl, "/");
      assert.equal(root.status, 200);
      assert.deepEqual(root.json, {
        status: "success",
        message: "Ownashop API",
      });

      // Liveness and readiness both report healthy while Mongo is connected.
      const health = await request(baseUrl, "/health");
      assert.equal(health.status, 200);
      assert.equal(health.json.status, "success");

      const ready = await request(baseUrl, "/health/ready");
      assert.equal(ready.status, 200);
      assert.equal(ready.json.database, "connected");

      const missing = await request(baseUrl, "/v1/does-not-exist");
      assert.equal(missing.status, 404);
      assert.equal(missing.json.success, false);

      const providers = await request(baseUrl, "/v1/auth/providers");
      assert.equal(providers.status, 200);
      assert.equal(typeof providers.json.body.google, "boolean");

      // Protected endpoints reject anonymous callers before any handler runs.
      for (const path of [
        "/v1/auth/me",
        "/v1/stores",
        "/v1/products",
        "/v1/customers",
        "/v1/invoices",
        "/v1/payments",
        "/v1/notifications",
        "/v1/reports/profit",
        "/v1/audit",
        "/v1/admin/audit",
        "/v1/subscriptions/current",
        "/v1/upload",
        "/v1/transfers",
      ]) {
        const response = await request(baseUrl, path, {
          method: path === "/v1/upload" ? "POST" : "GET",
          ...(path === "/v1/upload" && { body: {} }),
        });
        assert.equal(response.status, 401, `${path} should require login`);
      }

      // Validation errors return details and never reach controllers.
      const badRegister = await request(baseUrl, "/v1/auth/register", {
        method: "POST",
        body: { name: "A", email: "not-an-email", password: "short", phone: "x" },
      });
      assert.equal(badRegister.status, 400);
      assert.equal(badRegister.json.message, "Validation error");

      // Registering through the real HTTP endpoint creates the account,
      // organization, membership and tenant rows.
      const email = `registered-${randomBytes(5).toString("hex")}@example.com`;
      const phone = `+23480${Math.floor(10000000 + Math.random() * 89999999)}`;
      const register = await request(baseUrl, "/v1/auth/register", {
        method: "POST",
        body: {
          name: "Ada Trader",
          email,
          password: "StrongPass123!",
          phone,
        },
      });
      assert.equal(register.status, 201);
      assert.match(register.json.body.message, /Check your email/);

      const createdUser = await authUserModel
        .findOne({ email })
        .select("_id emailVerified")
        .lean();
      assert.ok(createdUser, "user row created");
      assert.equal(createdUser.emailVerified, false);

      const createdMember = await memberModel.findOne({
        userId: createdUser._id.toString(),
      });
      assert.ok(createdMember, "owner membership created");
      assert.equal(createdMember.role, "owner");
      const createdTenant = await tenantModel.findById(
        createdMember.organizationId,
      );
      assert.ok(createdTenant, "tenant row created");

      // A duplicate registration returns the same generic message and no
      // second account.
      const duplicate = await request(baseUrl, "/v1/auth/register", {
        method: "POST",
        body: {
          name: "Someone Else",
          email,
          password: "StrongPass123!",
          phone: "+2348099999999",
        },
      });
      assert.equal(duplicate.status, 201);
      assert.equal(duplicate.json.body.message, register.json.body.message);
      assert.equal(await authUserModel.countDocuments({ email }), 1);

      // Unverified users may log in, then are routed to verification by the app.
      const login = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: { identifier: email, password: "StrongPass123!" },
      });
      assert.equal(login.status, 200);
      assert.equal(login.json.body.user.email, email);
      assert.equal(login.json.body.user.emailVerified, false);
      const loginCookie = login.headers
        .getSetCookie()
        .map((entry) => entry.split(";")[0])
        .join("; ");
      assert.match(loginCookie, /session_token/);

      const meWithCookie = await request(baseUrl, "/v1/auth/me", {
        cookie: loginCookie,
      });
      assert.equal(meWithCookie.status, 200);
      assert.equal(meWithCookie.json.body.email, email);

      // Wrong password is rejected with the same generic message.
      const badLogin = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: { identifier: email, password: "WrongPass123!" },
      });
      assert.equal(badLogin.status, 401);
      assert.equal(badLogin.json.message, "Invalid email, phone, or password");

      // Logout clears the session server-side.
      const logout = await request(baseUrl, "/v1/auth/logout", {
        method: "POST",
        cookie: loginCookie,
      });
      assert.equal(logout.status, 200);
      const meAfterLogout = await request(baseUrl, "/v1/auth/me", {
        cookie: loginCookie,
      });
      assert.equal(meAfterLogout.status, 401);

      // Wrong OTP is a 400; forgot/resend stay generic.
      const verifyWrong = await request(
        baseUrl,
        `/v1/auth/verify-account?email=${encodeURIComponent(email)}`,
        { method: "POST", body: { otp: "000000" } },
      );
      assert.equal(verifyWrong.status, 400);
      const resend = await request(baseUrl, "/v1/auth/resend-otp", {
        method: "POST",
        body: { email },
      });
      assert.equal(resend.status, 200);
      const forgot = await request(baseUrl, "/v1/auth/forgot-password", {
        method: "POST",
        body: { email },
      });
      assert.equal(forgot.status, 200);
      assert.match(forgot.json.message, /If that email has an account/);
      const resetInvalid = await request(
        baseUrl,
        "/v1/auth/reset-password?token=bogus-token",
        { method: "POST", body: { password: "NewStrongPass123!" } },
      );
      assert.equal(resetInvalid.status, 400);

      // Authenticated profile, sessions and 2FA routes.
      const actor = await createTestActor({ name: "Session Owner" });
      const me = await actor.request("/v1/auth/me");
      assert.equal(me.status, 200);
      assert.equal(me.json.body.tenantId, actor.tenantId);
      assert.equal(me.json.body.tenantRole, "owner");

      const updateProfile = await actor.request("/v1/auth/profile", {
        method: "PATCH",
        body: { name: "Renamed Owner", phone: "+2348011112222" },
      });
      assert.equal(updateProfile.status, 200);
      assert.equal(updateProfile.json.body.name, "Renamed Owner");
      assert.equal(updateProfile.json.body.phone, "+2348011112222");

      const badPhone = await actor.request("/v1/auth/profile", {
        method: "PATCH",
        body: { phone: "08012345678" },
      });
      assert.equal(badPhone.status, 400);

      const sessions = await actor.request("/v1/auth/sessions");
      assert.equal(sessions.status, 200);
      assert.ok(Array.isArray(sessions.json.body));
      assert.equal(sessions.json.body.filter((s: any) => s.current).length, 1);

      const revokeOthers = await actor.request("/v1/auth/sessions/revoke-others", {
        method: "POST",
      });
      assert.equal(revokeOthers.status, 200);

      const revokeMissing = await actor.request(
        "/v1/auth/sessions/000000000000000000000000",
        { method: "DELETE" },
      );
      assert.equal(revokeMissing.status, 404);

      const enable2faWrong = await actor.request("/v1/auth/2fa/enable", {
        method: "POST",
        body: { password: "WrongPass123!" },
      });
      assert.equal(enable2faWrong.status, 401);

      const disable2faWrong = await actor.request("/v1/auth/2fa/disable", {
        method: "POST",
        body: { password: "WrongPass123!" },
      });
      assert.equal(disable2faWrong.status, 401);

      const confirmBad = await actor.request("/v1/auth/2fa/confirm", {
        method: "POST",
        body: { code: "000000" },
      });
      assert.equal(confirmBad.status, 400);

      const sendOtpWhileSignedIn = await actor.request("/v1/auth/2fa/send-otp", {
        method: "POST",
      });
      assert.equal(sendOtpWhileSignedIn.status, 400);

      const verifyLoginBad = await request(baseUrl, "/v1/auth/2fa/verify-login", {
        method: "POST",
        body: { code: "000000", method: "totp" },
      });
      assert.equal(verifyLoginBad.status, 400);

      const verifyBackupBad = await request(
        baseUrl,
        "/v1/auth/2fa/verify-backup",
        { method: "POST", body: { code: "wrongcode" } },
      );
      assert.equal(verifyBackupBad.status, 400);

      // Account export returns the caller's records with no-store caching.
      const exportResponse = await actor.request("/v1/auth/account/export");
      assert.equal(exportResponse.status, 200);
      assert.equal(exportResponse.headers.get("cache-control"), "no-store");
      assert.ok(exportResponse.json.body);

      // Admin routes require a member-less staff role with 2FA enrolled.
      const adminDenied = await actor.request("/v1/auth/users");
      assert.equal(adminDenied.status, 403);
      const adminAuditDenied = await actor.request(
        `/v1/admin/audit?tenantId=${actor.tenantId}`,
      );
      assert.equal(adminAuditDenied.status, 403);

      // Promoting a tenant owner to admin does not grant admin access: any
      // `member` row, even the owner's, disqualifies a staff account.
      await authUserModel.updateOne(
        { _id: new Types.ObjectId(actor.userId) },
        { $set: { role: "admin", twoFactorEnabled: true } },
      );
      const ownerPromoted = await actor.request("/v1/auth/users");
      assert.equal(ownerPromoted.status, 403);
      await authUserModel.updateOne(
        { _id: new Types.ObjectId(actor.userId) },
        { $set: { role: "user", twoFactorEnabled: false } },
      );

      const staffWithout2fa = await createTestStaffActor({
        twoFactorEnabled: false,
      });
      const gate = await staffWithout2fa.request("/v1/auth/users");
      assert.equal(gate.status, 403);
      assert.equal(gate.json.details?.code, "ADMIN_2FA_REQUIRED");
      assert.equal(gate.headers.get("cache-control"), "no-store");

      const staff = await createTestStaffActor({
        role: "super_admin",
        twoFactorEnabled: true,
      });
      const adminUsers = await staff.request("/v1/auth/users");
      assert.equal(adminUsers.status, 200);
      assert.equal(adminUsers.headers.get("cache-control"), "no-store");
      assert.ok(adminUsers.json.body.some((user: any) => user.email === staff.email));

      const adminAudit = await staff.request(
        `/v1/admin/audit?tenantId=${actor.tenantId}`,
      );
      assert.equal(adminAudit.status, 200);
      assert.equal(adminAudit.headers.get("cache-control"), "no-store");
      assert.ok(Array.isArray(adminAudit.json.body.items));

      const adminAuditMissing = await staff.request(
        "/v1/admin/audit?tenantId=000000000000000000000000",
      );
      assert.equal(adminAuditMissing.status, 404);

      // Cron endpoints require the shared secret.
      for (const path of [
        "/cron-email",
        "/cron-subscriptions",
        "/cron-uploads",
        "/cron-low-stock",
        "/cron-notifications",
      ]) {
        const denied = await request(baseUrl, path);
        assert.equal(denied.status, 401, `${path} requires cron secret`);
      }
      const cronHeaders = { "x-cron-secret": env.CRON_SECRET };
      for (const path of [
        "/cron-email",
        "/cron-subscriptions",
        "/cron-low-stock",
        "/cron-notifications",
      ]) {
        const allowed = await request(baseUrl, path, {
          method: "POST",
          headers: cronHeaders,
        });
        assert.equal(allowed.status, 200, `${path} runs with secret`);
        assert.equal(allowed.json.success, true, `${path} returns success payload`);
      }

      // Workflows are mounted but report 503 when QStash is not configured.
      const workflow = await request(baseUrl, "/workflows/trial-lifecycle", {
        method: "POST",
        body: {},
      });
      assert.equal(workflow.status, 503);

      // Paystack webhook: missing body/signature, forged signature, then an
      // unknown event acknowledged without side effects.
      const webhookNoBody = await request(baseUrl, "/webhooks/paystack", {
        method: "POST",
      });
      assert.equal(webhookNoBody.status, 400);
      const webhookNoSig = await request(baseUrl, "/webhooks/paystack", {
        method: "POST",
        body: { event: "unknown.event", data: {} },
      });
      assert.equal(webhookNoSig.status, 400);
      const forged = await request(baseUrl, "/webhooks/paystack", {
        method: "POST",
        body: { event: "unknown.event", data: {} },
        headers: { "x-paystack-signature": "forged" },
      });
      assert.equal(forged.status, 401);
      const rawBody = JSON.stringify({ event: "unknown.event", data: {} });
      const validSignature = createHmac("sha512", env.PAYSTACK_SECRET_KEY)
        .update(rawBody)
        .digest("hex");
      const acknowledged = await fetch(`${baseUrl}/webhooks/paystack`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-paystack-signature": validSignature,
        },
        body: rawBody,
      });
      assert.equal(acknowledged.status, 200);
      const acknowledgedBody = (await acknowledged.json()) as any;
      assert.equal(acknowledgedBody.body.received, true);

      // Public invoice page is unauthenticated but unknown tokens 404 as HTML.
      const badInvoice = await request(baseUrl, "/pay/not-a-real-token");
      assert.equal(badInvoice.status, 404);
      assert.match(badInvoice.headers.get("content-type") ?? "", /html/);
    });
  } finally {
    await db.close();
  }
});
