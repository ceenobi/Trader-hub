import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { test } from "node:test";
import { connectTestDb } from "./test-db.js";

/**
 * Admin password recovery mirrors the server capability gate: only an
 * eligible staff account (staff role and no tenant membership) receives a
 * link to the admin reset page; membership accounts keep the trader path.
 */
test("admin password recovery: staff-only links, trader path fallback, reset revocation", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createTestActor, createTestStaffActor, request, withServer },
      { default: authUserModel },
      { EmailService },
      { default: AuditLog },
      { default: authSessionModel },
    ] = await Promise.all([
      import("./http-harness.js"),
      import("../models/auth-user.model.js"),
      import("../services/email.service.js"),
      import("../models/audit-log.model.js"),
      import("../models/auth-session.model.js"),
    ]);

    const captured: Array<{ to: string; resetLink: string }> = [];
    const originalSend = EmailService.sendPasswordResetEmail;
    EmailService.sendPasswordResetEmail = async ({ user, resetLink }) => {
      captured.push({ to: String(user.email), resetLink });
      return { success: true, queued: true };
    };

    try {
      await withServer(async (baseUrl) => {
        const staff = await createTestStaffActor({
          role: "admin",
          twoFactorEnabled: true,
        });
        const staffObjectId = new Types.ObjectId(staff.userId);
        const resetMails = (to: string) =>
          captured.filter((mail) => mail.to === to);

        // An eligible staff member requesting recovery through the admin
        // portal gets the admin reset link.
        const staffRequest = await request(baseUrl, "/v1/auth/forgot-password", {
          method: "POST",
          body: { email: staff.email, portal: "admin" },
        });
        assert.equal(staffRequest.status, 200);
        assert.match(staffRequest.json.message, /If that email has an account/);
        const staffMails = resetMails(staff.email);
        assert.equal(staffMails.length, 1);
        const staffResetUrl = new URL(staffMails[0].resetLink);
        assert.equal(staffResetUrl.pathname, "/admin/reset-password");
        const staffResetToken = staffResetUrl.searchParams.get("token");
        assert.ok(staffResetToken, "staff reset link must carry a token");

        // Non-staff accounts never receive a reset link through the admin
        // portal, even with the correct address; the response stays generic.
        const trader = await createTestActor({ tenantName: "Recovery Trader" });
        const traderPortalRequest = await request(
          baseUrl,
          "/v1/auth/forgot-password",
          {
            method: "POST",
            body: { email: trader.email, portal: "admin" },
          },
        );
        assert.equal(traderPortalRequest.status, 200);
        assert.match(
          traderPortalRequest.json.message,
          /If that email has an account/,
        );
        assert.equal(resetMails(trader.email).length, 0);

        // A tenant member promoted to a staff role stays a trader account.
        await authUserModel.updateOne(
          { _id: new Types.ObjectId(trader.userId) },
          { $set: { role: "admin" } },
        );
        const promotedPortalRequest = await request(
          baseUrl,
          "/v1/auth/forgot-password",
          {
            method: "POST",
            body: { email: trader.email, portal: "admin" },
          },
        );
        assert.equal(promotedPortalRequest.status, 200);
        assert.match(
          promotedPortalRequest.json.message,
          /If that email has an account/,
        );
        assert.equal(resetMails(trader.email).length, 0);

        const unknownRequest = await request(
          baseUrl,
          "/v1/auth/forgot-password",
          {
            method: "POST",
            body: {
              email: `unknown-${randomBytes(4).toString("hex")}@example.com`,
              portal: "admin",
            },
          },
        );
        assert.equal(unknownRequest.status, 200);
        assert.match(unknownRequest.json.message, /If that email has an account/);

        const badPortalRequest = await request(
          baseUrl,
          "/v1/auth/forgot-password",
          {
            method: "POST",
            body: { email: trader.email, portal: "trader" },
          },
        );
        assert.equal(badPortalRequest.status, 400);

        // The trader forgot-password flow still sends the trader reset link,
        // including for a staff-role account that carries a member row.
        const traderForgot = await request(
          baseUrl,
          "/v1/auth/forgot-password",
          {
            method: "POST",
            body: { email: trader.email },
          },
        );
        assert.equal(traderForgot.status, 200);
        const traderMails = resetMails(trader.email);
        assert.equal(traderMails.length, 1);
        const traderResetUrl = new URL(traderMails[0].resetLink);
        assert.equal(traderResetUrl.pathname, "/reset-password");
        assert.ok(traderResetUrl.searchParams.get("token"));

        // Spending the staff reset token changes the password, revokes every
        // existing session, and cannot be replayed.
        const staffReset = await request(
          baseUrl,
          `/v1/auth/reset-password?token=${encodeURIComponent(staffResetToken)}`,
          {
            method: "POST",
            body: { password: "NewStrongPass123!" },
          },
        );
        assert.equal(staffReset.status, 200);
        assert.equal(staffReset.json.message, "Password updated successfully.");

        assert.equal(
          await authSessionModel.countDocuments({ userId: staffObjectId }),
          0,
          "reset must revoke existing staff sessions",
        );
        const meAfterReset = await request(baseUrl, "/v1/auth/me", {
          cookie: staff.cookie,
        });
        assert.equal(meAfterReset.status, 401);

        const replay = await request(
          baseUrl,
          `/v1/auth/reset-password?token=${encodeURIComponent(staffResetToken)}`,
          {
            method: "POST",
            body: { password: "AnotherStrongPass123!" },
          },
        );
        assert.equal(replay.status, 400);
        assert.match(replay.json.message, /invalid or has expired/);

        const oldPasswordLogin = await request(baseUrl, "/v1/auth/login", {
          method: "POST",
          body: {
            identifier: staff.email,
            password: staff.password,
            portal: "admin",
          },
        });
        assert.equal(oldPasswordLogin.status, 401);
        const newPasswordLogin = await request(baseUrl, "/v1/auth/login", {
          method: "POST",
          body: {
            identifier: staff.email,
            password: "NewStrongPass123!",
            portal: "admin",
          },
        });
        assert.equal(newPasswordLogin.status, 200);
        assert.equal(newPasswordLogin.json.body.twoFactorRequired, true);
        assert.equal(
          await authSessionModel.countDocuments({ userId: staffObjectId }),
          0,
          "staff still need their second factor before an admin session exists",
        );

        // A reset request for eligible staff routes to the admin page even
        // when it starts from the unmarked forgot-password endpoint.
        const staffUnmarked = await request(
          baseUrl,
          "/v1/auth/forgot-password",
          {
            method: "POST",
            body: { email: staff.email },
          },
        );
        assert.equal(staffUnmarked.status, 200);
        const staffMailsAfter = resetMails(staff.email);
        assert.equal(staffMailsAfter.length, 2);
        assert.equal(
          new URL(staffMailsAfter[1].resetLink).pathname,
          "/admin/reset-password",
        );

        assert.ok(
          (await AuditLog.countDocuments({
            action: "password_reset_requested",
          })) >= 1,
        );
        assert.ok(
          (await AuditLog.countDocuments({ action: "password_reset" })) >= 1,
        );
      });
    } finally {
      EmailService.sendPasswordResetEmail = originalSend;
    }
  } finally {
    await db.close();
  }
});
