import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { test } from "node:test";
import { connectTestDb } from "./test-db.js";

type StaffMutationAction =
  | "promote"
  | "demote"
  | "suspend"
  | "restore"
  | "revoke-sessions"
  | "reset-2fa";

type StaffMutationRoute = {
  action: StaffMutationAction;
  suffix: string;
  confirmation: string;
  requiredReason: boolean;
  validBody: { reason?: string; confirmation: string };
};

const STAFF_MUTATION_ROUTES: StaffMutationRoute[] = [
  {
    action: "promote",
    suffix: "promote",
    confirmation: "PROMOTE",
    requiredReason: false,
    validBody: { reason: "Access review", confirmation: "PROMOTE" },
  },
  {
    action: "demote",
    suffix: "demote",
    confirmation: "DEMOTE",
    requiredReason: false,
    validBody: { reason: "Access review", confirmation: "DEMOTE" },
  },
  {
    action: "suspend",
    suffix: "suspend",
    confirmation: "SUSPEND",
    requiredReason: true,
    validBody: { reason: "Access review", confirmation: "SUSPEND" },
  },
  {
    action: "restore",
    suffix: "restore",
    confirmation: "RESTORE",
    requiredReason: false,
    validBody: { reason: "Access review", confirmation: "RESTORE" },
  },
  {
    action: "revoke-sessions",
    suffix: "revoke-sessions",
    confirmation: "REVOKE",
    requiredReason: false,
    validBody: { reason: "Access review", confirmation: "REVOKE" },
  },
  {
    action: "reset-2fa",
    suffix: "reset-2fa",
    confirmation: "RESET",
    requiredReason: true,
    validBody: { reason: "Access review", confirmation: "RESET" },
  },
];

const REASON_MESSAGE = "Enter a reason of up to 300 characters.";

const STAFF_ITEM_KEYS = [
  "createdAt",
  "email",
  "emailVerified",
  "id",
  "isSuspended",
  "lastLoginAt",
  "name",
  "role",
  "twoFactorEnabled",
];

/**
 * End-to-end contract for platform staff management: safe staff directory,
 * super-admin-only mutations, validation, idempotency, self/last-super-admin
 * protections, session/2FA revocation, and audit rows with no secrets.
 */
test("admin staff: directory, create, lifecycle mutations, audit, and secret safety", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createTestActor, createTestStaffActor, request, withServer },
      { default: authUserModel },
      { default: authSessionModel },
      { default: memberModel },
      { default: AuditLog },
      { auth, authDb },
      {
        ADMIN_2FA_REQUIRED_CODE,
        ADMIN_2FA_REQUIRED_MESSAGE,
        ADMIN_ACCESS_DENIED_MESSAGE,
        ADMIN_SUPER_ADMIN_REQUIRED_CODE,
        ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE,
        GENERIC_ACCESS_DENIED_MESSAGE,
      },
      { demoteStaffService, suspendStaffService },
    ] = await Promise.all([
      import("./http-harness.js"),
      import("../models/auth-user.model.js"),
      import("../models/auth-session.model.js"),
      import("../models/member.model.js"),
      import("../models/audit-log.model.js"),
      import("../config/auth.js"),
      import("../libs/auth-messages.js"),
      import("../services/admin-staff.service.js"),
    ]);

    const run = randomBytes(4).toString("hex");

    const sessionCount = (userId: string) =>
      authSessionModel.countDocuments({
        userId: new Types.ObjectId(userId),
      });

    const staffAuditFilter = {
      action: {
        $in: [
          "admin_staff_listed",
          "staff_created",
          "staff_promoted",
          "staff_demoted",
          "staff_suspended",
          "staff_restored",
          "staff_sessions_revoked",
          "staff_two_factor_reset",
        ],
      },
    };

    const mutationAuditFilter = {
      action: {
        $in: [
          "staff_created",
          "staff_promoted",
          "staff_demoted",
          "staff_suspended",
          "staff_restored",
          "staff_sessions_revoked",
          "staff_two_factor_reset",
        ],
      },
    };

    const assertMutationResponse = (
      response: { status: number; headers: Headers; text: string; json: any },
      expected: { message: string; changed: boolean },
    ) => {
      assert.equal(response.status, 200, response.text);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(response.json, {
        success: true,
        message: expected.message,
        body: { changed: expected.changed },
      });
    };

    const validationIssues = (response: { json: any }): Array<any> =>
      response.json?.details?.details ?? [];

    const expectValidationError = (
      response: { status: number; json: any; text: string },
      path: string,
      message: string,
      label: string,
    ) => {
      assert.equal(response.status, 400, `${label}: ${response.text}`);
      assert.ok(
        validationIssues(response).some(
          (issue) =>
            issue.path?.join(".") === path && issue.message === message,
        ),
        `${label}: expected ${path} -> ${message}, got ${JSON.stringify(
          validationIssues(response),
        )}`,
      );
    };

    await withServer(async (baseUrl) => {
      const superAdmin = await createTestStaffActor({
        role: "super_admin",
        twoFactorEnabled: true,
        name: "Root Staff",
        email: `root-${run}@ownashop.example`,
      });
      const adminStaff = await createTestStaffActor({
        role: "admin",
        twoFactorEnabled: true,
        name: "Read Staff",
        email: `reader-${run}@ownashop.example`,
      });
      const superAdminNo2fa = await createTestStaffActor({
        role: "super_admin",
        twoFactorEnabled: false,
        name: "No Two Factor",
        email: `no2fa-${run}@ownashop.example`,
      });
      const suspendedSuperAdmin = await createTestStaffActor({
        role: "super_admin",
        twoFactorEnabled: true,
        name: "Suspended Staff",
        email: `suspended-${run}@ownashop.example`,
      });
      await authUserModel.updateOne(
        { _id: new Types.ObjectId(suspendedSuperAdmin.userId) },
        { $set: { isSuspended: true } },
      );
      const staffWithMember = await createTestStaffActor({
        role: "super_admin",
        twoFactorEnabled: true,
        name: "Tenant Member Staff",
        email: `member-${run}@ownashop.example`,
      });
      await memberModel.create({
        organizationId: new Types.ObjectId(),
        userId: new Types.ObjectId(staffWithMember.userId),
        role: "owner",
        status: "active",
      });
      const trader = await createTestActor({
        tenantName: "Staff Test Shop",
        email: `trader-${run}@example.com`,
      });

      // --- 1. Access matrix ----------------------------------------------
      const anonymousList = await request(baseUrl, "/v1/admin/staff");
      assert.equal(anonymousList.status, 401);
      assert.equal(anonymousList.headers.get("cache-control"), "no-store");

      const traderList = await trader.request("/v1/admin/staff");
      assert.equal(traderList.status, 403);
      assert.equal(traderList.json.message, ADMIN_ACCESS_DENIED_MESSAGE);

      const adminList = await adminStaff.request("/v1/admin/staff");
      assert.equal(adminList.status, 200, adminList.text);
      assert.equal(adminList.headers.get("cache-control"), "no-store");

      const superAdminList = await superAdmin.request("/v1/admin/staff");
      assert.equal(superAdminList.status, 200, superAdminList.text);

      const no2faList = await superAdminNo2fa.request("/v1/admin/staff");
      assert.equal(no2faList.status, 403);
      assert.equal(no2faList.json.message, ADMIN_2FA_REQUIRED_MESSAGE);
      assert.equal(no2faList.json.details?.code, ADMIN_2FA_REQUIRED_CODE);

      const suspendedList =
        await suspendedSuperAdmin.request("/v1/admin/staff");
      assert.equal(suspendedList.status, 403);
      assert.equal(suspendedList.json.message, GENERIC_ACCESS_DENIED_MESSAGE);

      const memberList = await staffWithMember.request("/v1/admin/staff");
      assert.equal(memberList.status, 403);
      assert.equal(memberList.json.message, ADMIN_ACCESS_DENIED_MESSAGE);

      const adminSessionsBeforeDenied = await sessionCount(adminStaff.userId);
      for (const route of STAFF_MUTATION_ROUTES) {
        const path = `/v1/admin/staff/${adminStaff.userId}/${route.suffix}`;

        const anonymous = await request(baseUrl, path, {
          method: "POST",
          body: {},
        });
        assert.equal(anonymous.status, 401, `${route.action} anonymous`);

        const traderResponse = await trader.request(path, {
          method: "POST",
          body: {},
        });
        assert.equal(traderResponse.status, 403, `${route.action} trader`);
        assert.equal(traderResponse.json.message, ADMIN_ACCESS_DENIED_MESSAGE);

        const adminResponse = await adminStaff.request(path, {
          method: "POST",
          body: {},
        });
        assert.equal(adminResponse.status, 403, `${route.action} admin`);
        assert.equal(
          adminResponse.json.message,
          ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE,
        );
        assert.equal(
          adminResponse.json.details?.code,
          ADMIN_SUPER_ADMIN_REQUIRED_CODE,
        );

        const no2faResponse = await superAdminNo2fa.request(path, {
          method: "POST",
          body: {},
        });
        assert.equal(no2faResponse.status, 403, `${route.action} no 2fa`);
        assert.equal(no2faResponse.json.message, ADMIN_2FA_REQUIRED_MESSAGE);

        const suspendedResponse = await suspendedSuperAdmin.request(path, {
          method: "POST",
          body: {},
        });
        assert.equal(
          suspendedResponse.status,
          403,
          `${route.action} suspended staff`,
        );
        assert.equal(
          suspendedResponse.json.message,
          GENERIC_ACCESS_DENIED_MESSAGE,
        );

        const memberResponse = await staffWithMember.request(path, {
          method: "POST",
          body: {},
        });
        assert.equal(memberResponse.status, 403, `${route.action} member row`);
        assert.equal(
          memberResponse.json.message,
          ADMIN_ACCESS_DENIED_MESSAGE,
        );

        // Role gate runs before param/body validation.
        const adminMalformed = await adminStaff.request(
          `/v1/admin/staff/not-an-id/${route.suffix}`,
          { method: "POST", body: {} },
        );
        assert.equal(adminMalformed.status, 403);
        assert.equal(
          adminMalformed.json.message,
          ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE,
        );
      }

      const createAsAdmin = await adminStaff.request("/v1/admin/staff", {
        method: "POST",
        body: {
          name: "Blocked Person",
          email: `blocked-${run}@ownashop.example`,
          role: "admin",
        },
      });
      assert.equal(createAsAdmin.status, 403);
      assert.equal(
        createAsAdmin.json.message,
        ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE,
      );

      const adminTarget = await authUserModel
        .findById(adminStaff.userId)
        .lean();
      assert.ok(adminTarget);
      assert.equal(adminTarget.role, "admin");
      assert.notEqual(adminTarget.isSuspended, true);
      assert.equal(
        await sessionCount(adminStaff.userId),
        adminSessionsBeforeDenied,
        "denied mutations must not revoke sessions",
      );
      assert.equal(
        await AuditLog.countDocuments(mutationAuditFilter),
        0,
        "denied mutations must write no audit row",
      );

      // --- 2. Directory list, filters, pagination and safe DTO ----------
      const listResponse = await adminStaff.request(
        `/v1/admin/staff?search=${encodeURIComponent(run)}`,
      );
      assert.equal(listResponse.status, 200, listResponse.text);
      assert.equal(listResponse.headers.get("cache-control"), "no-store");
      assert.equal(listResponse.json.success, true);
      assert.equal(listResponse.json.body.page, 1);
      assert.equal(listResponse.json.body.limit, 20);
      assert.equal(listResponse.json.body.total, 4);
      assert.equal(listResponse.json.body.items.length, 4);
      const listedIds = new Set<string>(
        listResponse.json.body.items.map((item: any) => item.id),
      );
      assert.deepEqual(
        listedIds,
        new Set([
          superAdmin.userId,
          adminStaff.userId,
          superAdminNo2fa.userId,
          suspendedSuperAdmin.userId,
        ]),
      );
      assert.equal(listedIds.has(staffWithMember.userId), false);
      assert.equal(listedIds.has(trader.userId), false);
      for (const item of listResponse.json.body.items) {
        assert.deepEqual(Object.keys(item).sort(), STAFF_ITEM_KEYS);
      }
      for (const forbidden of [
        "password",
        "backupCodes",
        "twoFactorSecret",
        "secret",
        "phone",
        "tenantId",
        "member",
        "__v",
        "StrongPass123!",
        "$2",
      ]) {
        assert.equal(
          listResponse.text.includes(forbidden),
          false,
          `staff list must not expose ${forbidden}`,
        );
      }

      const adminOnly = await adminStaff.request(
        `/v1/admin/staff?search=${encodeURIComponent(run)}&role=admin`,
      );
      assert.equal(adminOnly.status, 200);
      assert.deepEqual(
        adminOnly.json.body.items.map((item: any) => item.id),
        [adminStaff.userId],
      );

      const activeSuperAdmins = await adminStaff.request(
        `/v1/admin/staff?search=${encodeURIComponent(run)}&role=super_admin&status=active`,
      );
      assert.equal(activeSuperAdmins.status, 200);
      assert.deepEqual(
        new Set(
          activeSuperAdmins.json.body.items.map((item: any) => item.id),
        ),
        new Set([superAdmin.userId, superAdminNo2fa.userId]),
      );

      const suspendedOnly = await adminStaff.request(
        `/v1/admin/staff?search=${encodeURIComponent(run)}&status=suspended`,
      );
      assert.equal(suspendedOnly.status, 200);
      assert.deepEqual(
        suspendedOnly.json.body.items.map((item: any) => item.id),
        [suspendedSuperAdmin.userId],
      );

      const caseInsensitiveSearch = await adminStaff.request(
        `/v1/admin/staff?search=${encodeURIComponent(`ROOT-${run}`)}`,
      );
      assert.equal(caseInsensitiveSearch.status, 200);
      assert.deepEqual(
        caseInsensitiveSearch.json.body.items.map((item: any) => item.id),
        [superAdmin.userId],
      );

      const pageTwo = await adminStaff.request(
        `/v1/admin/staff?search=${encodeURIComponent(run)}&limit=1&page=2`,
      );
      assert.equal(pageTwo.status, 200);
      assert.equal(pageTwo.json.body.total, 4);
      assert.equal(pageTwo.json.body.page, 2);
      assert.equal(pageTwo.json.body.limit, 1);
      assert.equal(pageTwo.json.body.items.length, 1);
      assert.ok(listedIds.has(pageTwo.json.body.items[0].id));

      const auditBeforeInvalidList = await AuditLog.countDocuments({
        action: "admin_staff_listed",
      });
      const unknownListQuery = await adminStaff.request(
        "/v1/admin/staff?extra=1",
      );
      assert.equal(unknownListQuery.status, 400);
      const invalidRole = await adminStaff.request(
        "/v1/admin/staff?role=owner",
      );
      assert.equal(invalidRole.status, 400);
      const invalidStatus = await adminStaff.request(
        "/v1/admin/staff?status=deleted",
      );
      assert.equal(invalidStatus.status, 400);
      const invalidPage = await adminStaff.request("/v1/admin/staff?page=0");
      assert.equal(invalidPage.status, 400);
      const invalidLimit = await adminStaff.request(
        "/v1/admin/staff?limit=101",
      );
      assert.equal(invalidLimit.status, 400);
      const longSearch = await adminStaff.request(
        `/v1/admin/staff?search=${"s".repeat(101)}`,
      );
      assert.equal(longSearch.status, 400);
      const emptySearch = await adminStaff.request("/v1/admin/staff?search=");
      assert.equal(emptySearch.status, 400);
      assert.equal(
        await AuditLog.countDocuments({ action: "admin_staff_listed" }),
        auditBeforeInvalidList,
        "rejected list queries must not write an audit row",
      );

      const adminListAudit = await AuditLog.findOne({
        action: "admin_staff_listed",
        actorId: new Types.ObjectId(adminStaff.userId),
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(adminListAudit);
      assert.equal(adminListAudit.actorRole, "admin");
      assert.equal(adminListAudit.targetType, "platform");
      assert.equal(adminListAudit.summary, "Viewed the platform staff directory");
      assert.equal(adminListAudit.metadata?.hasSearch, true);
      assert.equal("search" in (adminListAudit.metadata ?? {}), false);
      assert.equal(JSON.stringify(adminListAudit).includes(run), false);

      // --- 3. Create staff: validation, one-time password, duplicate guard --
      const beforeCreateAudit = await AuditLog.countDocuments({
        action: "staff_created",
      });
      const malformedCreate = await superAdmin.request("/v1/admin/staff", {
        method: "POST",
        body: {
          name: "Valid Person",
          email: `valid-${run}@ownashop.example`,
          role: "admin",
          extra: true,
        },
      });
      expectValidationError(
        malformedCreate,
        "",
        'Unrecognized key: "extra"',
        "create unknown key",
      );

      const shortName = await superAdmin.request("/v1/admin/staff", {
        method: "POST",
        body: {
          name: "A",
          email: `valid-${run}@ownashop.example`,
          role: "admin",
        },
      });
      expectValidationError(
        shortName,
        "name",
        "Name must be at least 2 characters.",
        "create short name",
      );

      const missingName = await superAdmin.request("/v1/admin/staff", {
        method: "POST",
        body: {
          email: `valid-${run}@ownashop.example`,
          role: "admin",
        },
      });
      expectValidationError(
        missingName,
        "name",
        "Enter the staff member's name.",
        "create missing name",
      );

      const badEmail = await superAdmin.request("/v1/admin/staff", {
        method: "POST",
        body: {
          name: "Valid Person",
          email: "not-an-email",
          role: "admin",
        },
      });
      expectValidationError(
        badEmail,
        "email",
        "Enter a valid email address",
        "create invalid email",
      );

      const badRole = await superAdmin.request("/v1/admin/staff", {
        method: "POST",
        body: {
          name: "Valid Person",
          email: `valid-${run}@ownashop.example`,
          role: "owner",
        },
      });
      assert.equal(badRole.status, 400);
      assert.ok(
        validationIssues(badRole).some((issue) => issue.path?.join(".") === "role"),
      );

      const missingRole = await superAdmin.request("/v1/admin/staff", {
        method: "POST",
        body: {
          name: "Valid Person",
          email: `valid-${run}@ownashop.example`,
        },
      });
      assert.equal(missingRole.status, 400);
      assert.ok(
        validationIssues(missingRole).some(
          (issue) => issue.path?.join(".") === "role",
        ),
      );

      const rejectedCreateEmail = `new-${run}@ownashop.example`;
      assert.equal(
        await authUserModel.countDocuments({ email: rejectedCreateEmail }),
        0,
      );
      assert.equal(
        await AuditLog.countDocuments({ action: "staff_created" }),
        beforeCreateAudit,
      );

      const createdEmail = `New-${run}@Example.COM`;
      const normalizedCreatedEmail = createdEmail.toLowerCase();
      const createResponse = await request(baseUrl, "/v1/admin/staff", {
        method: "POST",
        cookie: superAdmin.cookie,
        body: {
          name: "New Staffer",
          email: createdEmail,
          role: "admin",
        },
        headers: {
          "user-agent": "admin-staff-test",
          "x-forwarded-for": "198.51.100.61",
        },
      });
      assert.equal(createResponse.status, 201, createResponse.text);
      assert.equal(createResponse.headers.get("cache-control"), "no-store");
      assert.equal(createResponse.json.success, true);
      assert.match(createResponse.json.message, /one-time password/i);
      assert.deepEqual(
        Object.keys(createResponse.json.body).sort(),
        ["oneTimePassword", "staff"],
      );
      const oneTimePassword: string =
        createResponse.json.body.oneTimePassword;
      assert.equal(typeof oneTimePassword, "string");
      assert.ok(oneTimePassword.length >= 24);
      assert.equal(
        createResponse.text.split(oneTimePassword).length - 1,
        1,
        "one-time password must be returned exactly once",
      );
      const createdStaff = createResponse.json.body.staff;
      assert.deepEqual(Object.keys(createdStaff).sort(), STAFF_ITEM_KEYS);
      assert.equal(createdStaff.name, "New Staffer");
      assert.equal(createdStaff.email, normalizedCreatedEmail);
      assert.equal(createdStaff.role, "admin");
      assert.equal(createdStaff.isSuspended, false);
      assert.equal(createdStaff.twoFactorEnabled, false);
      assert.equal(createdStaff.emailVerified, true);
      assert.equal(createdStaff.lastLoginAt, null);

      const createdUser = await authUserModel
        .findById(createdStaff.id)
        .lean();
      assert.ok(createdUser);
      assert.equal(createdUser.email, normalizedCreatedEmail);
      assert.equal(createdUser.role, "admin");
      assert.equal(createdUser.emailVerified, true);
      assert.equal(createdUser.isOnboarded, false);
      assert.equal(
        await memberModel.countDocuments({
          userId: new Types.ObjectId(createdStaff.id),
        }),
        0,
      );
      assert.equal(await sessionCount(createdStaff.id), 0);
      const credentialAccount = await authDb.collection("account").findOne({
        userId: { $in: [createdStaff.id, new Types.ObjectId(createdStaff.id)] },
      });
      assert.ok(credentialAccount);
      assert.notEqual(credentialAccount.password, oneTimePassword);

      const createdAudit = await AuditLog.find({
        action: "staff_created",
        targetId: createdStaff.id,
      }).lean();
      assert.equal(createdAudit.length, 1);
      const createdAuditRow = createdAudit[0];
      assert.equal(createdAuditRow.actorId?.toString(), superAdmin.userId);
      assert.equal(createdAuditRow.actorRole, "super_admin");
      assert.equal(createdAuditRow.targetType, "user");
      assert.equal(
        createdAuditRow.summary,
        `Created platform admin account for ${normalizedCreatedEmail}`,
      );
      assert.deepEqual(createdAuditRow.metadata, {
        role: "admin",
        outcome: "created",
      });
      assert.equal(createdAuditRow.ip, "198.51.100.61");
      assert.equal(createdAuditRow.userAgent, "admin-staff-test");
      const serializedCreatedAudit = JSON.stringify(createdAuditRow);
      assert.equal(serializedCreatedAudit.includes(oneTimePassword), false);
      assert.equal(serializedCreatedAudit.includes("password"), false);
      assert.equal(
        await AuditLog.countDocuments({ action: "admin_granted" }),
        0,
      );

      // The generated password works once for sign-in.
      const signInCreated = await auth.api.signInEmail({
        body: { email: normalizedCreatedEmail, password: oneTimePassword },
        asResponse: true,
      });
      assert.equal(signInCreated.ok, true);
      assert.equal(
        (await signInCreated.json()).user.email,
        normalizedCreatedEmail,
      );
      assert.ok((await sessionCount(createdStaff.id)) >= 1);

      const duplicateCreate = await superAdmin.request("/v1/admin/staff", {
        method: "POST",
        body: {
          name: "Duplicate Person",
          email: createdEmail,
          role: "super_admin",
        },
      });
      assert.equal(duplicateCreate.status, 409, duplicateCreate.text);
      assert.deepEqual(duplicateCreate.json, {
        success: false,
        message: "An account with this email already exists.",
      });
      assert.equal(
        await authUserModel.countDocuments({ email: normalizedCreatedEmail }),
        1,
      );
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_created",
          targetId: createdStaff.id,
        }),
        1,
      );

      const traderEmailCreate = await superAdmin.request("/v1/admin/staff", {
        method: "POST",
        body: {
          name: "Trader Account",
          email: trader.email,
          role: "admin",
        },
      });
      assert.equal(traderEmailCreate.status, 409, traderEmailCreate.text);
      const traderAfterCreate = await authUserModel
        .findById(trader.userId)
        .lean();
      assert.equal(traderAfterCreate?.role, "user");
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_created",
          targetId: trader.userId,
        }),
        0,
      );

      const existingStaffCreate = await superAdmin.request("/v1/admin/staff", {
        method: "POST",
        body: {
          name: "Already Staff",
          email: superAdmin.email,
          role: "admin",
        },
      });
      assert.equal(existingStaffCreate.status, 409, existingStaffCreate.text);
      const superAdminAfterDuplicate = await authUserModel
        .findById(superAdmin.userId)
        .lean();
      assert.equal(superAdminAfterDuplicate?.role, "super_admin");

      // --- 4. Promote / demote -------------------------------------------
      const promoteTargetId = createdStaff.id;
      const sessionsBeforePromote = await sessionCount(promoteTargetId);
      assert.ok(sessionsBeforePromote >= 1);
      const promoteResponse = await request(
        baseUrl,
        `/v1/admin/staff/${promoteTargetId}/promote`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { reason: "  Needs controls  ", confirmation: "PROMOTE" },
          headers: {
            "user-agent": "admin-staff-test",
            "x-forwarded-for": "198.51.100.62",
          },
        },
      );
      assertMutationResponse(promoteResponse, {
        message: "Staff member promoted to super admin.",
        changed: true,
      });
      assert.equal(promoteResponse.text.includes("Needs controls"), false);
      assert.equal(
        promoteResponse.text.includes(normalizedCreatedEmail),
        false,
      );
      assert.equal(
        (await authUserModel.findById(promoteTargetId).lean())?.role,
        "super_admin",
      );
      assert.equal(await sessionCount(promoteTargetId), 0);

      const promoteAuditRows = await AuditLog.find({
        action: "staff_promoted",
        targetId: promoteTargetId,
      }).lean();
      assert.equal(promoteAuditRows.length, 1);
      const promoteAudit = promoteAuditRows[0];
      assert.equal(promoteAudit.actorId?.toString(), superAdmin.userId);
      assert.equal(promoteAudit.actorRole, "super_admin");
      assert.equal(promoteAudit.targetType, "user");
      assert.equal(
        promoteAudit.summary,
        `Promoted ${normalizedCreatedEmail} to super_admin`,
      );
      assert.deepEqual(promoteAudit.metadata, {
        from: "admin",
        to: "super_admin",
        reason: "Needs controls",
      });
      assert.equal(promoteAudit.ip, "198.51.100.62");
      assert.equal(promoteAudit.userAgent, "admin-staff-test");

      const promoteRepeat = await superAdmin.request(
        `/v1/admin/staff/${promoteTargetId}/promote`,
        { method: "POST", body: { confirmation: "PROMOTE" } },
      );
      assertMutationResponse(promoteRepeat, {
        message: "Staff member is already a super admin.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_promoted",
          targetId: promoteTargetId,
        }),
        1,
      );

      // Optional reason omitted records no reason key.
      const promoteTarget2 = await createTestStaffActor({
        role: "admin",
        twoFactorEnabled: false,
        email: `promote2-${run}@ownashop.example`,
      });
      const promoteNoReason = await superAdmin.request(
        `/v1/admin/staff/${promoteTarget2.userId}/promote`,
        { method: "POST", body: { confirmation: "PROMOTE" } },
      );
      assertMutationResponse(promoteNoReason, {
        message: "Staff member promoted to super admin.",
        changed: true,
      });
      const promoteNoReasonAudit = await AuditLog.findOne({
        action: "staff_promoted",
        targetId: promoteTarget2.userId,
      }).lean();
      assert.ok(promoteNoReasonAudit);
      assert.deepEqual(promoteNoReasonAudit.metadata, {
        from: "admin",
        to: "super_admin",
      });
      assert.equal(
        (await authUserModel.findById(promoteTarget2.userId).lean())?.role,
        "super_admin",
      );

      const demoteNoReason = await superAdmin.request(
        `/v1/admin/staff/${promoteTarget2.userId}/demote`,
        { method: "POST", body: { confirmation: "DEMOTE" } },
      );
      assertMutationResponse(demoteNoReason, {
        message: "Staff member moved to admin.",
        changed: true,
      });
      const demoteNoReasonAudit = await AuditLog.findOne({
        action: "staff_demoted",
        targetId: promoteTarget2.userId,
      }).lean();
      assert.ok(demoteNoReasonAudit);
      assert.deepEqual(demoteNoReasonAudit.metadata, {
        from: "super_admin",
        to: "admin",
      });
      assert.equal(
        (await authUserModel.findById(promoteTarget2.userId).lean())?.role,
        "admin",
      );

      // Demoting a super_admin revokes sessions and records the reason.
      const signInPromoted = await auth.api.signInEmail({
        body: {
          email: normalizedCreatedEmail,
          password: oneTimePassword,
        },
        asResponse: true,
      });
      assert.equal(signInPromoted.ok, true);
      assert.ok((await sessionCount(promoteTargetId)) >= 1);
      const demoteResponse = await request(
        baseUrl,
        `/v1/admin/staff/${promoteTargetId}/demote`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { reason: "  Role review  ", confirmation: "DEMOTE" },
          headers: {
            "user-agent": "admin-staff-test",
            "x-forwarded-for": "198.51.100.63",
          },
        },
      );
      assertMutationResponse(demoteResponse, {
        message: "Staff member moved to admin.",
        changed: true,
      });
      assert.equal(demoteResponse.text.includes("Role review"), false);
      assert.equal(
        (await authUserModel.findById(promoteTargetId).lean())?.role,
        "admin",
      );
      assert.equal(await sessionCount(promoteTargetId), 0);
      const demoteAudit = await AuditLog.findOne({
        action: "staff_demoted",
        targetId: promoteTargetId,
      }).lean();
      assert.ok(demoteAudit);
      assert.equal(demoteAudit.actorId?.toString(), superAdmin.userId);
      assert.equal(demoteAudit.actorRole, "super_admin");
      assert.equal(
        demoteAudit.summary,
        `Moved ${normalizedCreatedEmail} from super_admin to admin`,
      );
      assert.deepEqual(demoteAudit.metadata, {
        from: "super_admin",
        to: "admin",
        reason: "Role review",
      });
      assert.equal(demoteAudit.ip, "198.51.100.63");
      assert.equal(demoteAudit.userAgent, "admin-staff-test");

      const demoteRepeat = await superAdmin.request(
        `/v1/admin/staff/${promoteTargetId}/demote`,
        { method: "POST", body: { confirmation: "DEMOTE" } },
      );
      assertMutationResponse(demoteRepeat, {
        message: "Staff member is already an admin.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_demoted",
          targetId: promoteTargetId,
        }),
        1,
      );

      const demoteAuditBeforeSelf = await AuditLog.countDocuments({
        action: "staff_demoted",
        targetId: superAdmin.userId,
      });
      const selfDemote = await superAdmin.request(
        `/v1/admin/staff/${superAdmin.userId}/demote`,
        { method: "POST", body: { confirmation: "DEMOTE" } },
      );
      assert.equal(selfDemote.status, 400, selfDemote.text);
      assert.deepEqual(selfDemote.json, {
        success: false,
        message: "You cannot demote your own account.",
      });
      assert.equal(
        (await authUserModel.findById(superAdmin.userId).lean())?.role,
        "super_admin",
      );
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_demoted",
          targetId: superAdmin.userId,
        }),
        demoteAuditBeforeSelf,
      );

      // --- 5. Suspend / restore ------------------------------------------
      const suspendTarget = await createTestStaffActor({
        role: "admin",
        twoFactorEnabled: true,
        email: `suspend-${run}@ownashop.example`,
      });
      const suspendTargetSessions = await sessionCount(suspendTarget.userId);
      assert.ok(suspendTargetSessions >= 1);
      const suspendResponse = await request(
        baseUrl,
        `/v1/admin/staff/${suspendTarget.userId}/suspend`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { reason: "  Security review  ", confirmation: "SUSPEND" },
          headers: {
            "user-agent": "admin-staff-test",
            "x-forwarded-for": "198.51.100.64",
          },
        },
      );
      assertMutationResponse(suspendResponse, {
        message: "Staff account suspended.",
        changed: true,
      });
      assert.equal(suspendResponse.text.includes("Security review"), false);
      assert.equal(suspendResponse.text.includes(suspendTarget.email), false);
      const suspendedUser = await authUserModel
        .findById(suspendTarget.userId)
        .lean();
      assert.ok(suspendedUser);
      assert.equal(suspendedUser.isSuspended, true);
      assert.equal(suspendedUser.role, "admin");
      assert.equal(await sessionCount(suspendTarget.userId), 0);
      assert.equal(
        (await suspendTarget.request("/v1/auth/me")).status,
        401,
      );

      const suspendAudits = await AuditLog.find({
        action: "staff_suspended",
        targetId: suspendTarget.userId,
      }).lean();
      assert.equal(suspendAudits.length, 1);
      const suspendAudit = suspendAudits[0];
      assert.equal(suspendAudit.actorId?.toString(), superAdmin.userId);
      assert.equal(suspendAudit.actorRole, "super_admin");
      assert.equal(suspendAudit.targetType, "user");
      assert.equal(
        suspendAudit.summary,
        `Suspended staff account ${suspendTarget.email}`,
      );
      assert.deepEqual(suspendAudit.metadata, {
        reason: "Security review",
        role: "admin",
      });
      assert.equal(suspendAudit.ip, "198.51.100.64");
      assert.equal(suspendAudit.userAgent, "admin-staff-test");

      const suspendRepeat = await superAdmin.request(
        `/v1/admin/staff/${suspendTarget.userId}/suspend`,
        {
          method: "POST",
          body: { reason: "Different reason", confirmation: "SUSPEND" },
        },
      );
      assertMutationResponse(suspendRepeat, {
        message: "Staff account was already suspended.",
        changed: false,
      });
      assert.equal(
        (await authUserModel.findById(suspendTarget.userId).lean())
          ?.isSuspended,
        true,
      );
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_suspended",
          targetId: suspendTarget.userId,
        }),
        1,
      );

      const suspendAuditBeforeSelf = await AuditLog.countDocuments({
        action: "staff_suspended",
        targetId: superAdmin.userId,
      });
      const selfSuspend = await superAdmin.request(
        `/v1/admin/staff/${superAdmin.userId}/suspend`,
        {
          method: "POST",
          body: { reason: "Self test", confirmation: "SUSPEND" },
        },
      );
      assert.equal(selfSuspend.status, 400, selfSuspend.text);
      assert.deepEqual(selfSuspend.json, {
        success: false,
        message: "You cannot suspend your own account.",
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_suspended",
          targetId: superAdmin.userId,
        }),
        suspendAuditBeforeSelf,
      );
      assert.notEqual(
        (await authUserModel.findById(superAdmin.userId).lean())?.isSuspended,
        true,
      );

      const restoreResponse = await superAdmin.request(
        `/v1/admin/staff/${suspendTarget.userId}/restore`,
        { method: "POST", body: { confirmation: "RESTORE" } },
      );
      assertMutationResponse(restoreResponse, {
        message: "Staff account restored.",
        changed: true,
      });
      const restoredUser = await authUserModel
        .findById(suspendTarget.userId)
        .lean();
      assert.ok(restoredUser);
      assert.equal(restoredUser.isSuspended, false);
      assert.equal(restoredUser.role, "admin");
      const restoreAudits = await AuditLog.find({
        action: "staff_restored",
        targetId: suspendTarget.userId,
      }).lean();
      assert.equal(restoreAudits.length, 1);
      assert.equal(restoreAudits[0].actorId?.toString(), superAdmin.userId);
      assert.equal(restoreAudits[0].actorRole, "super_admin");
      assert.equal(
        restoreAudits[0].summary,
        `Restored staff account ${suspendTarget.email}`,
      );
      assert.deepEqual(restoreAudits[0].metadata, { role: "admin" });

      const restoreRepeat = await superAdmin.request(
        `/v1/admin/staff/${suspendTarget.userId}/restore`,
        { method: "POST", body: { confirmation: "RESTORE" } },
      );
      assertMutationResponse(restoreRepeat, {
        message: "Staff account was not suspended.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_restored",
          targetId: suspendTarget.userId,
        }),
        1,
      );

      // Optional restore reason is recorded in metadata only.
      const secondSuspend = await superAdmin.request(
        `/v1/admin/staff/${suspendTarget.userId}/suspend`,
        {
          method: "POST",
          body: { reason: "Second suspension", confirmation: "SUSPEND" },
        },
      );
      assertMutationResponse(secondSuspend, {
        message: "Staff account suspended.",
        changed: true,
      });
      const restoreWithReason = await superAdmin.request(
        `/v1/admin/staff/${suspendTarget.userId}/restore`,
        {
          method: "POST",
          body: { reason: "  Cleared  ", confirmation: "RESTORE" },
        },
      );
      assertMutationResponse(restoreWithReason, {
        message: "Staff account restored.",
        changed: true,
      });
      assert.equal(restoreWithReason.text.includes("Cleared"), false);
      const latestRestoreAudit = await AuditLog.findOne({
        action: "staff_restored",
        targetId: suspendTarget.userId,
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(latestRestoreAudit);
      assert.deepEqual(latestRestoreAudit.metadata, {
        role: "admin",
        reason: "Cleared",
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_restored",
          targetId: suspendTarget.userId,
        }),
        2,
      );

      // --- 6. Revoke sessions --------------------------------------------
      const sessionTarget = await createTestStaffActor({
        role: "admin",
        twoFactorEnabled: false,
        email: `sessions-${run}@ownashop.example`,
      });
      const sessionTargetSessions = await sessionCount(sessionTarget.userId);
      assert.ok(sessionTargetSessions >= 1);
      const revokeResponse = await request(
        baseUrl,
        `/v1/admin/staff/${sessionTarget.userId}/revoke-sessions`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { reason: "  Device lost  ", confirmation: "REVOKE" },
          headers: {
            "user-agent": "admin-staff-test",
            "x-forwarded-for": "198.51.100.65",
          },
        },
      );
      assertMutationResponse(revokeResponse, {
        message: "Staff sessions revoked.",
        changed: true,
      });
      assert.equal(revokeResponse.text.includes("Device lost"), false);
      assert.equal(await sessionCount(sessionTarget.userId), 0);
      assert.equal((await sessionTarget.request("/v1/auth/me")).status, 401);
      const revokeAudits = await AuditLog.find({
        action: "staff_sessions_revoked",
        targetId: sessionTarget.userId,
      }).lean();
      assert.equal(revokeAudits.length, 1);
      assert.equal(revokeAudits[0].actorId?.toString(), superAdmin.userId);
      assert.equal(revokeAudits[0].actorRole, "super_admin");
      assert.equal(
        revokeAudits[0].summary,
        `Revoked staff sessions for ${sessionTarget.email}`,
      );
      assert.deepEqual(revokeAudits[0].metadata, {
        sessions: sessionTargetSessions,
        reason: "Device lost",
      });
      assert.equal(revokeAudits[0].ip, "198.51.100.65");
      assert.equal(revokeAudits[0].userAgent, "admin-staff-test");

      const revokeRepeat = await superAdmin.request(
        `/v1/admin/staff/${sessionTarget.userId}/revoke-sessions`,
        { method: "POST", body: { confirmation: "REVOKE" } },
      );
      assertMutationResponse(revokeRepeat, {
        message: "Staff member had no active sessions.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_sessions_revoked",
          targetId: sessionTarget.userId,
        }),
        1,
      );

      const revokeNoSessions = await superAdmin.request(
        `/v1/admin/staff/${promoteTarget2.userId}/revoke-sessions`,
        { method: "POST", body: { confirmation: "REVOKE" } },
      );
      assertMutationResponse(revokeNoSessions, {
        message: "Staff member had no active sessions.",
        changed: false,
      });

      const superAdminSessionsBeforeSelf = await sessionCount(
        superAdmin.userId,
      );
      const selfRevoke = await superAdmin.request(
        `/v1/admin/staff/${superAdmin.userId}/revoke-sessions`,
        { method: "POST", body: { confirmation: "REVOKE" } },
      );
      assert.equal(selfRevoke.status, 400, selfRevoke.text);
      assert.deepEqual(selfRevoke.json, {
        success: false,
        message: "You cannot revoke your own sessions from staff management.",
      });
      assert.equal(
        await sessionCount(superAdmin.userId),
        superAdminSessionsBeforeSelf,
      );

      // --- 7. Reset 2FA --------------------------------------------------
      const resetTarget = await createTestStaffActor({
        role: "admin",
        twoFactorEnabled: true,
        email: `reset-${run}@ownashop.example`,
      });
      assert.ok((await sessionCount(resetTarget.userId)) >= 1);
      const twoFactorSecret = "JBSWY3DPEHPK3PXP";
      const backupCode = `backup-secret-${run}`;
      await authDb.collection("twoFactor").insertOne({
        _id: new Types.ObjectId(),
        userId: new Types.ObjectId(resetTarget.userId),
        secret: twoFactorSecret,
        backupCodes: [backupCode],
        verified: true,
        failedVerificationCount: 0,
      });
      const untouchedUserId = new Types.ObjectId();
      await authDb.collection("verification").insertMany([
        {
          _id: new Types.ObjectId(),
          identifier: `trust-device-${run}-a`,
          value: resetTarget.userId,
          expiresAt: new Date(Date.now() + 86_400_000),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          _id: new Types.ObjectId(),
          identifier: `trust-device-${run}-b`,
          value: new Types.ObjectId(resetTarget.userId),
          expiresAt: new Date(Date.now() + 86_400_000),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          _id: new Types.ObjectId(),
          identifier: `trust-device-${run}-other`,
          value: untouchedUserId,
          expiresAt: new Date(Date.now() + 86_400_000),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);

      const resetAuditBefore = await AuditLog.countDocuments({
        action: "staff_two_factor_reset",
        targetId: resetTarget.userId,
      });
      const resetResponse = await request(
        baseUrl,
        `/v1/admin/staff/${resetTarget.userId}/reset-2fa`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { reason: "  Lost device  ", confirmation: "RESET" },
          headers: {
            "user-agent": "admin-staff-test",
            "x-forwarded-for": "198.51.100.66",
          },
        },
      );
      assertMutationResponse(resetResponse, {
        message: "Two-factor authentication reset.",
        changed: true,
      });
      assert.equal(resetResponse.text.includes("Lost device"), false);
      assert.equal(resetResponse.text.includes(twoFactorSecret), false);
      assert.equal(resetResponse.text.includes(backupCode), false);
      const resetUser = await authUserModel
        .findById(resetTarget.userId)
        .lean();
      assert.ok(resetUser);
      assert.equal(resetUser.twoFactorEnabled, false);
      assert.equal(resetUser.role, "admin");
      assert.equal(
        await authDb.collection("twoFactor").countDocuments({
          userId: {
            $in: [
              resetTarget.userId,
              new Types.ObjectId(resetTarget.userId),
            ],
          },
        }),
        0,
      );
      assert.equal(
        await authDb.collection("verification").countDocuments({
          value: {
            $in: [
              resetTarget.userId,
              new Types.ObjectId(resetTarget.userId),
            ],
          },
        }),
        0,
      );
      assert.equal(
        await authDb.collection("verification").countDocuments({
          identifier: `trust-device-${run}-other`,
        }),
        1,
        "reset must not delete unrelated verification rows",
      );
      assert.equal(await sessionCount(resetTarget.userId), 0);
      assert.equal(
        (await resetTarget.request("/v1/admin/overview")).status,
        401,
      );

      const resetAudits = await AuditLog.find({
        action: "staff_two_factor_reset",
        targetId: resetTarget.userId,
      }).lean();
      assert.equal(resetAudits.length, resetAuditBefore + 1);
      const resetAudit = resetAudits[resetAudits.length - 1];
      assert.equal(resetAudit.actorId?.toString(), superAdmin.userId);
      assert.equal(resetAudit.actorRole, "super_admin");
      assert.equal(resetAudit.targetType, "user");
      assert.equal(
        resetAudit.summary,
        `Reset two-factor authentication for ${resetTarget.email}`,
      );
      assert.deepEqual(resetAudit.metadata, { reason: "Lost device" });
      assert.equal(resetAudit.ip, "198.51.100.66");
      assert.equal(resetAudit.userAgent, "admin-staff-test");
      const serializedResetAudit = JSON.stringify(resetAudit);
      assert.equal(serializedResetAudit.includes(twoFactorSecret), false);
      assert.equal(serializedResetAudit.includes(backupCode), false);
      assert.equal(serializedResetAudit.includes("secret"), false);

      const resetRepeat = await superAdmin.request(
        `/v1/admin/staff/${resetTarget.userId}/reset-2fa`,
        {
          method: "POST",
          body: { reason: "Second reset", confirmation: "RESET" },
        },
      );
      assertMutationResponse(resetRepeat, {
        message: "Two-factor authentication was not enabled.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_two_factor_reset",
          targetId: resetTarget.userId,
        }),
        resetAuditBefore + 1,
      );

      const noTwoFactorTarget = await createTestStaffActor({
        role: "admin",
        twoFactorEnabled: false,
        email: `no2fa-target-${run}@ownashop.example`,
      });
      const resetNoop = await superAdmin.request(
        `/v1/admin/staff/${noTwoFactorTarget.userId}/reset-2fa`,
        {
          method: "POST",
          body: { reason: "Not enrolled", confirmation: "RESET" },
        },
      );
      assertMutationResponse(resetNoop, {
        message: "Two-factor authentication was not enabled.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_two_factor_reset",
          targetId: noTwoFactorTarget.userId,
        }),
        0,
      );
      assert.ok((await sessionCount(noTwoFactorTarget.userId)) >= 1);

      const selfResetAuditBefore = await AuditLog.countDocuments({
        action: "staff_two_factor_reset",
        targetId: superAdmin.userId,
      });
      const selfReset = await superAdmin.request(
        `/v1/admin/staff/${superAdmin.userId}/reset-2fa`,
        {
          method: "POST",
          body: { reason: "Self test", confirmation: "RESET" },
        },
      );
      assert.equal(selfReset.status, 400, selfReset.text);
      assert.deepEqual(selfReset.json, {
        success: false,
        message: "You cannot reset your own two-factor authentication.",
      });
      assert.equal(
        (await authUserModel.findById(superAdmin.userId).lean())
          ?.twoFactorEnabled,
        true,
      );
      assert.equal(
        await AuditLog.countDocuments({
          action: "staff_two_factor_reset",
          targetId: superAdmin.userId,
        }),
        selfResetAuditBefore,
      );

      // --- 8. Validation for every mutation route ------------------------
      const validationTarget = await createTestStaffActor({
        role: "admin",
        twoFactorEnabled: true,
        email: `validation-${run}@ownashop.example`,
      });
      const validationSessions = await sessionCount(validationTarget.userId);
      const missingStaffId = new Types.ObjectId().toString();
      const mutationAuditBeforeValidation = await AuditLog.countDocuments({
        ...mutationAuditFilter,
        targetId: validationTarget.userId,
      });

      for (const route of STAFF_MUTATION_ROUTES) {
        const path = `/v1/admin/staff/${validationTarget.userId}/${route.suffix}`;

        const malformedId = await superAdmin.request(
          `/v1/admin/staff/not-an-id/${route.suffix}`,
          { method: "POST", body: route.validBody },
        );
        expectValidationError(
          malformedId,
          "userId",
          "Choose a valid staff account",
          `${route.action} malformed id`,
        );

        const unknownKey = await superAdmin.request(path, {
          method: "POST",
          body: { ...route.validBody, extra: true },
        });
        expectValidationError(
          unknownKey,
          "",
          'Unrecognized key: "extra"',
          `${route.action} unknown key`,
        );

        const wrongCase = await superAdmin.request(path, {
          method: "POST",
          body: {
            ...route.validBody,
            confirmation: route.confirmation.toLowerCase(),
          },
        });
        expectValidationError(
          wrongCase,
          "confirmation",
          `Type ${route.confirmation} to confirm.`,
          `${route.action} lowercase confirmation`,
        );

        const missingConfirmation = await superAdmin.request(path, {
          method: "POST",
          body: {
            ...(route.requiredReason && {
              reason: route.validBody.reason,
            }),
          },
        });
        expectValidationError(
          missingConfirmation,
          "confirmation",
          `Type ${route.confirmation} to confirm.`,
          `${route.action} missing confirmation`,
        );

        const wrongTypeConfirmation = await superAdmin.request(path, {
          method: "POST",
          body: { ...route.validBody, confirmation: true },
        });
        assert.equal(
          wrongTypeConfirmation.status,
          400,
          `${route.action} non-string confirmation`,
        );

        for (const [label, reason] of [
          ["blank reason", "   "],
          ["empty reason", ""],
          ["over-300 reason", "r".repeat(301)],
        ] as const) {
          const response = await superAdmin.request(path, {
            method: "POST",
            body: { ...route.validBody, reason },
          });
          expectValidationError(
            response,
            "reason",
            REASON_MESSAGE,
            `${route.action} ${label}`,
          );
        }

        const wrongTypeReason = await superAdmin.request(path, {
          method: "POST",
          body: { ...route.validBody, reason: 123 },
        });
        assert.equal(
          wrongTypeReason.status,
          400,
          `${route.action} non-string reason`,
        );

        if (route.requiredReason) {
          const missingReason = await superAdmin.request(path, {
            method: "POST",
            body: { confirmation: route.confirmation },
          });
          expectValidationError(
            missingReason,
            "reason",
            REASON_MESSAGE,
            `${route.action} missing reason`,
          );
        }

        const unknownStaff = await superAdmin.request(
          `/v1/admin/staff/${missingStaffId}/${route.suffix}`,
          { method: "POST", body: route.validBody },
        );
        assert.equal(unknownStaff.status, 404, `${route.action} unknown id`);
        assert.deepEqual(unknownStaff.json, {
          success: false,
          message: "Staff account not found.",
        });

        const traderTarget = await superAdmin.request(
          `/v1/admin/staff/${trader.userId}/${route.suffix}`,
          { method: "POST", body: route.validBody },
        );
        assert.equal(traderTarget.status, 404, `${route.action} trader id`);
        assert.equal(traderTarget.json.message, "Staff account not found.");

        const memberTarget = await superAdmin.request(
          `/v1/admin/staff/${staffWithMember.userId}/${route.suffix}`,
          { method: "POST", body: route.validBody },
        );
        assert.equal(memberTarget.status, 404, `${route.action} member staff`);
        assert.equal(memberTarget.json.message, "Staff account not found.");
      }

      const validationTargetAfter = await authUserModel
        .findById(validationTarget.userId)
        .lean();
      assert.ok(validationTargetAfter);
      assert.equal(validationTargetAfter.role, "admin");
      assert.notEqual(validationTargetAfter.isSuspended, true);
      assert.equal(validationTargetAfter.twoFactorEnabled, true);
      assert.equal(
        await sessionCount(validationTarget.userId),
        validationSessions,
      );
      assert.equal(
        await AuditLog.countDocuments({
          ...mutationAuditFilter,
          targetId: validationTarget.userId,
        }),
        mutationAuditBeforeValidation,
        "validation failures and non-targets must write no audit row",
      );

      // --- 9. Last active super admin guard at the service boundary ------
      const originalSuperAdmins = await authUserModel
        .find({ role: "super_admin" })
        .select("_id")
        .lean();
      const soleTarget = superAdminNo2fa;
      try {
        await authUserModel.updateMany(
          {
            role: "super_admin",
            _id: { $ne: new Types.ObjectId(soleTarget.userId) },
          },
          { $set: { role: "admin" } },
        );
        const auditCount = (action: string) =>
          AuditLog.countDocuments({ action });
        const demoteAuditBefore = await auditCount("staff_demoted");
        const suspendAuditBefore = await auditCount("staff_suspended");

        const refusedDemote = await demoteStaffService({
          userId: soleTarget.userId,
          actor: { actorId: trader.userId, actorRole: "super_admin" },
        });
        assert.deepEqual(refusedDemote, {
          success: false,
          status: 400,
          message: "Cannot demote the last active super admin.",
        });
        const refusedSuspend = await suspendStaffService({
          userId: soleTarget.userId,
          reason: "Last admin test",
          actor: { actorId: trader.userId, actorRole: "super_admin" },
        });
        assert.deepEqual(refusedSuspend, {
          success: false,
          status: 400,
          message: "Cannot suspend the last active super admin.",
        });
        assert.equal(
          (await authUserModel.findById(soleTarget.userId).lean())?.role,
          "super_admin",
        );
        assert.notEqual(
          (await authUserModel.findById(soleTarget.userId).lean())
            ?.isSuspended,
          true,
        );
        assert.equal(
          await AuditLog.countDocuments({ action: "staff_demoted" }),
          demoteAuditBefore,
          "refused demote must not write an audit row",
        );
        assert.equal(
          await AuditLog.countDocuments({ action: "staff_suspended" }),
          suspendAuditBefore,
          "refused suspend must not write an audit row",
        );
      } finally {
        for (const row of originalSuperAdmins) {
          await authUserModel.updateOne(
            { _id: row._id },
            { $set: { role: "super_admin" } },
          );
        }
      }

      // --- 10. No secrets anywhere in staff audit rows -------------------
      const staffAudits = await AuditLog.find({
        ...staffAuditFilter,
        targetId: {
          $in: [
            createdStaff.id,
            promoteTargetId,
            promoteTarget2.userId,
            suspendTarget.userId,
            sessionTarget.userId,
            resetTarget.userId,
            noTwoFactorTarget.userId,
            validationTarget.userId,
          ],
        },
      }).lean();
      const serializedAudits = JSON.stringify(staffAudits);
      assert.equal(serializedAudits.includes(oneTimePassword), false);
      assert.equal(serializedAudits.includes(twoFactorSecret), false);
      assert.equal(serializedAudits.includes(backupCode), false);
      assert.equal(serializedAudits.includes("StrongPass123!"), false);
      assert.equal(serializedAudits.includes("$2b$"), false);
      for (const row of staffAudits) {
        const keys = Object.keys(row.metadata ?? {});
        for (const key of keys) {
          assert.equal(
            /password|secret|code|token|hash/i.test(key),
            false,
            `audit metadata key ${key} looks like a credential`,
          );
        }
      }
    });
  } finally {
    await db.close();
  }
});
