import assert from "node:assert/strict";
import { Types } from "mongoose";
import { test } from "node:test";
import { connectTestDb } from "./test-db.js";

type ControlAction = "suspend" | "restore" | "pause" | "resume";

type ControlRoute = {
  action: ControlAction;
  path: (tenantId: string) => string;
  confirmation: string;
  requiredReason: boolean;
  validBody: { reason: string; confirmation: string };
  changedMessage: string;
  noopMessage: string;
  auditAction: string;
};

const CONTROL_ROUTES: ControlRoute[] = [
  {
    action: "suspend",
    path: (tenantId) => `/v1/admin/businesses/${tenantId}/suspend`,
    confirmation: "SUSPEND",
    requiredReason: true,
    validBody: { reason: "Access review", confirmation: "SUSPEND" },
    changedMessage: "Business suspended.",
    noopMessage: "Business was already suspended.",
    auditAction: "business_suspended",
  },
  {
    action: "restore",
    path: (tenantId) => `/v1/admin/businesses/${tenantId}/restore`,
    confirmation: "RESTORE",
    requiredReason: false,
    validBody: { reason: "Access review", confirmation: "RESTORE" },
    changedMessage: "Business restored.",
    noopMessage: "Business was not suspended.",
    auditAction: "business_restored",
  },
  {
    action: "pause",
    path: (tenantId) =>
      `/v1/admin/businesses/${tenantId}/payments/pause`,
    confirmation: "PAUSE",
    requiredReason: true,
    validBody: { reason: "Access review", confirmation: "PAUSE" },
    changedMessage: "Online payments paused.",
    noopMessage: "Online payments were already paused.",
    auditAction: "business_payments_paused",
  },
  {
    action: "resume",
    path: (tenantId) =>
      `/v1/admin/businesses/${tenantId}/payments/resume`,
    confirmation: "RESUME",
    requiredReason: false,
    validBody: { reason: "Access review", confirmation: "RESUME" },
    changedMessage: "Online payments resumed.",
    noopMessage: "Online payments were not paused.",
    auditAction: "business_payments_resumed",
  },
];

const REASON_MESSAGE = "Enter a reason of up to 300 characters.";
const PAUSED_PAYMENT_MESSAGE =
  "Online payments are paused for this business. Pay by bank transfer using the details on the bill.";

/**
 * End-to-end contract for the Phase 2 super-admin business controls:
 * suspend/restore a business and pause/resume online payments.
 */
test("admin controls: access, validation, transitions, independence, and audit contract", async (t) => {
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
      { default: tenantModel },
      { default: memberModel },
      { default: AuditLog },
      { default: invoiceModel },
      { default: paymentModel },
      {
        ADMIN_2FA_REQUIRED_CODE,
        ADMIN_2FA_REQUIRED_MESSAGE,
        ADMIN_ACCESS_DENIED_MESSAGE,
        ADMIN_SUPER_ADMIN_REQUIRED_CODE,
        ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE,
        BLOCKED_SIGN_IN_MESSAGE,
        GENERIC_ACCESS_DENIED_MESSAGE,
      },
      {
        restoreTenantService,
        suspendTenantService,
      },
      {
        pauseTenantPaymentsService,
        resumeTenantPaymentsService,
      },
      { createInvoiceToken, invoiceTokenHash },
      {
        getPublicInvoiceService,
        initializeInvoicePaymentService,
      },
    ] = await Promise.all([
      import("./http-harness.js"),
      import("../models/auth-user.model.js"),
      import("../models/auth-session.model.js"),
      import("../models/tenant.model.js"),
      import("../models/member.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("../libs/auth-messages.js"),
      import("../services/tenant-suspension.service.js"),
      import("../services/tenant-payments.service.js"),
      import("../libs/invoice-token.js"),
      import("../services/invoice-payment.service.js"),
    ]);

    const assertMutationResponse = (
      response: {
        status: number;
        headers: Headers;
        text: string;
        json: any;
      },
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

    const insertIssuedInvoice = async ({
      tenantId,
      createdBy,
      number,
    }: {
      tenantId: string;
      createdBy: string;
      number: string;
    }) => {
      const invoiceId = new Types.ObjectId();
      const token = createInvoiceToken(invoiceId.toString(), 0);
      await invoiceModel.collection.insertOne({
        _id: invoiceId,
        tenantId: new Types.ObjectId(tenantId),
        storeId: new Types.ObjectId(),
        number,
        tokenHash: invoiceTokenHash(token),
        tokenVersion: 0,
        customerSnapshot: {
          name: "Control Test Buyer",
          phone: "+2348000000000",
          email: "buyer-controls@example.com",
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
        createdBy: new Types.ObjectId(createdBy),
        events: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      return token;
    };

    await withServer(async (baseUrl) => {
      const superAdmin = await createTestStaffActor({
        role: "super_admin",
        twoFactorEnabled: true,
      });
      const adminStaff = await createTestStaffActor({
        role: "admin",
        twoFactorEnabled: true,
      });
      const superAdminNo2fa = await createTestStaffActor({
        role: "super_admin",
        twoFactorEnabled: false,
      });
      const suspendedSuperAdmin = await createTestStaffActor({
        role: "super_admin",
        twoFactorEnabled: true,
      });
      await authUserModel.updateOne(
        { _id: new Types.ObjectId(suspendedSuperAdmin.userId) },
        { $set: { isSuspended: true } },
      );
      const staffWithMember = await createTestStaffActor({
        role: "super_admin",
        twoFactorEnabled: true,
      });
      await memberModel.create({
        organizationId: new Types.ObjectId(),
        userId: new Types.ObjectId(staffWithMember.userId),
        role: "owner",
        status: "active",
      });

      // --- 1. Access matrix ----------------------------------------------
      const accessTarget = await createTestActor({
        tenantName: "Access Target Shop",
      });
      const accessTenantId = accessTarget.tenantId;
      const accessSessionsBefore = await authSessionModel.countDocuments({
        userId: new Types.ObjectId(accessTarget.userId),
      });
      assert.ok(accessSessionsBefore > 0);
      // Actor creation signs in, which writes one auth audit row; capture it
      // so the test proves denied mutations add nothing.
      const accessAuditBefore = await AuditLog.countDocuments({
        tenantId: new Types.ObjectId(accessTenantId),
      });
      const accessTransitionAuditFilter = {
        tenantId: new Types.ObjectId(accessTenantId),
        action: {
          $in: [
            "business_suspended",
            "business_restored",
            "business_payments_paused",
            "business_payments_resumed",
          ],
        },
      };

      for (const route of CONTROL_ROUTES) {
        const path = route.path(accessTenantId);

        const anonymous = await request(baseUrl, path, {
          method: "POST",
          body: route.validBody,
        });
        assert.equal(anonymous.status, 401, `${route.action} anonymous`);
        assert.equal(anonymous.headers.get("cache-control"), "no-store");

        const traderResponse = await accessTarget.request(path, {
          method: "POST",
          body: route.validBody,
        });
        assert.equal(traderResponse.status, 403, `${route.action} trader`);
        assert.equal(
          traderResponse.json.message,
          ADMIN_ACCESS_DENIED_MESSAGE,
        );
        assert.equal(traderResponse.headers.get("cache-control"), "no-store");

        const adminResponse = await adminStaff.request(path, {
          method: "POST",
          body: route.validBody,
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
        assert.equal(adminResponse.headers.get("cache-control"), "no-store");

        const no2faResponse = await superAdminNo2fa.request(path, {
          method: "POST",
          body: route.validBody,
        });
        assert.equal(no2faResponse.status, 403, `${route.action} no 2FA`);
        assert.equal(
          no2faResponse.json.message,
          ADMIN_2FA_REQUIRED_MESSAGE,
        );
        assert.equal(
          no2faResponse.json.details?.code,
          ADMIN_2FA_REQUIRED_CODE,
        );

        const suspendedResponse = await suspendedSuperAdmin.request(path, {
          method: "POST",
          body: route.validBody,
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
          body: route.validBody,
        });
        assert.equal(memberResponse.status, 403, `${route.action} member row`);
        assert.equal(
          memberResponse.json.message,
          ADMIN_ACCESS_DENIED_MESSAGE,
        );
      }

      // Role gate runs before param/body validation.
      const adminMalformed = await adminStaff.request(
        "/v1/admin/businesses/not-an-id/suspend",
        { method: "POST", body: {} },
      );
      assert.equal(adminMalformed.status, 403);
      assert.equal(
        adminMalformed.json.message,
        ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE,
      );
      const superMalformed = await superAdmin.request(
        "/v1/admin/businesses/not-an-id/suspend",
        { method: "POST", body: {} },
      );
      assert.equal(superMalformed.status, 400);

      const accessTenant = await tenantModel
        .findById(accessTenantId)
        .lean();
      assert.ok(accessTenant);
      assert.equal(accessTenant.suspendedAt, undefined);
      assert.equal(accessTenant.paymentsSuspendedAt, undefined);
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(accessTenantId),
        }),
        accessAuditBefore,
        "denied mutations must write no audit row",
      );
      assert.equal(
        await AuditLog.countDocuments(accessTransitionAuditFilter),
        0,
        "denied mutations must write no transition audit row",
      );
      assert.equal(
        await authSessionModel.countDocuments({
          userId: new Types.ObjectId(accessTarget.userId),
        }),
        accessSessionsBefore,
        "denied mutations must not revoke tenant sessions",
      );

      // --- 2. Validation and no-op validation failures -------------------
      const validationTarget = await createTestActor({
        tenantName: "Validation Shop",
      });
      const validationTenantId = validationTarget.tenantId;
      const missingTenantId = new Types.ObjectId().toString();

      for (const route of CONTROL_ROUTES) {
        const path = route.path(validationTenantId);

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

        const blankReason = await superAdmin.request(path, {
          method: "POST",
          body: { reason: "   ", confirmation: route.confirmation },
        });
        expectValidationError(
          blankReason,
          "reason",
          REASON_MESSAGE,
          `${route.action} blank reason`,
        );

        const emptyReason = await superAdmin.request(path, {
          method: "POST",
          body: { reason: "", confirmation: route.confirmation },
        });
        expectValidationError(
          emptyReason,
          "reason",
          REASON_MESSAGE,
          `${route.action} empty reason`,
        );

        const longReason = await superAdmin.request(path, {
          method: "POST",
          body: { reason: "r".repeat(301), confirmation: route.confirmation },
        });
        expectValidationError(
          longReason,
          "reason",
          REASON_MESSAGE,
          `${route.action} over-300 reason`,
        );

        const wrongTypeReason = await superAdmin.request(path, {
          method: "POST",
          body: { reason: 123, confirmation: route.confirmation },
        });
        assert.equal(
          wrongTypeReason.status,
          400,
          `${route.action} non-string reason`,
        );

        const missingConfirmation = await superAdmin.request(path, {
          method: "POST",
          body: { reason: "Valid reason" },
        });
        expectValidationError(
          missingConfirmation,
          "confirmation",
          `Type ${route.confirmation} to confirm.`,
          `${route.action} missing confirmation`,
        );

        const wrongCase = await superAdmin.request(path, {
          method: "POST",
          body: {
            reason: "Valid reason",
            confirmation: route.confirmation.toLowerCase(),
          },
        });
        expectValidationError(
          wrongCase,
          "confirmation",
          `Type ${route.confirmation} to confirm.`,
          `${route.action} lowercase confirmation`,
        );

        const wrongTypeConfirmation = await superAdmin.request(path, {
          method: "POST",
          body: { reason: "Valid reason", confirmation: true },
        });
        assert.equal(
          wrongTypeConfirmation.status,
          400,
          `${route.action} non-string confirmation`,
        );

        const malformedId = await superAdmin.request(
          route.path("not-an-id"),
          { method: "POST", body: route.validBody },
        );
        expectValidationError(
          malformedId,
          "tenantId",
          "Choose a valid business",
          `${route.action} malformed tenant id`,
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

        const unknownTenant = await superAdmin.request(
          route.path(missingTenantId),
          { method: "POST", body: route.validBody },
        );
        assert.equal(unknownTenant.status, 404, `${route.action} unknown id`);
        assert.deepEqual(unknownTenant.json, {
          success: false,
          message: "Business not found.",
        });
        assert.equal(unknownTenant.headers.get("cache-control"), "no-store");
      }

      // Optional reasons may be omitted for restore/resume and are no-ops on
      // an active, unpaused tenant; no audit rows are written.
      const restoreOmitted = await superAdmin.request(
        CONTROL_ROUTES[1].path(validationTenantId),
        { method: "POST", body: { confirmation: "RESTORE" } },
      );
      assertMutationResponse(restoreOmitted, {
        message: "Business was not suspended.",
        changed: false,
      });
      const resumeOmitted = await superAdmin.request(
        CONTROL_ROUTES[3].path(validationTenantId),
        { method: "POST", body: { confirmation: "RESUME" } },
      );
      assertMutationResponse(resumeOmitted, {
        message: "Online payments were not paused.",
        changed: false,
      });

      const validationTenant = await tenantModel
        .findById(validationTenantId)
        .lean();
      assert.ok(validationTenant);
      assert.equal(validationTenant.suspendedAt, undefined);
      assert.equal(validationTenant.paymentsSuspendedAt, undefined);
      // The only row for the tenant is the actor's sign-in row written when
      // the fixture was created; validation failures and no-ops add nothing.
      const validationAuditRows = await AuditLog.find({
        tenantId: new Types.ObjectId(validationTenantId),
      }).lean();
      assert.ok(
        validationAuditRows.every((row) => row.action === "signin"),
        "validation failures/no-ops must write no audit row",
      );
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(missingTenantId),
        }),
        0,
      );

      // --- 3. Suspend / restore lifecycle --------------------------------
      const suspendActor = await createTestActor({
        tenantName: "Suspend Lifecycle Shop",
      });
      await tenantModel.updateOne(
        { _id: new Types.ObjectId(suspendActor.tenantId) },
        {
          $set: {
            paystackSubaccountCode: "ACCT_suspend_test",
            payoutAccount: {
              bankName: "Test Bank",
              accountNumber: "0123456789",
              accountName: "Suspend Lifecycle Shop",
            },
          },
        },
      );
      const suspendToken = await insertIssuedInvoice({
        tenantId: suspendActor.tenantId,
        createdBy: suspendActor.userId,
        number: "INV-SUSPEND-1",
      });
      assert.ok(await getPublicInvoiceService(suspendToken));

      const suspendResponse = await request(
        baseUrl,
        `/v1/admin/businesses/${suspendActor.tenantId}/suspend`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { reason: "  Fraud review  ", confirmation: "SUSPEND" },
          headers: {
            "user-agent": "admin-controls-test",
            "x-forwarded-for": "198.51.100.44",
          },
        },
      );
      assertMutationResponse(suspendResponse, {
        message: "Business suspended.",
        changed: true,
      });
      assert.equal(
        suspendResponse.text.includes("Fraud review"),
        false,
        "mutation response must never echo the reason",
      );
      assert.equal(
        suspendResponse.text.includes(suspendActor.email),
        false,
        "mutation response must never leak owner PII",
      );

      const suspendedTenant = await tenantModel
        .findById(suspendActor.tenantId)
        .lean();
      assert.ok(suspendedTenant);
      assert.ok(suspendedTenant.suspendedAt instanceof Date);
      const firstSuspendedAt = suspendedTenant.suspendedAt;
      assert.equal(suspendedTenant.suspendedReason, "Fraud review");
      assert.equal(
        suspendedTenant.suspendedBy?.toString(),
        superAdmin.userId,
      );
      assert.equal(suspendedTenant.paymentsSuspendedAt, undefined);
      assert.equal(suspendedTenant.paymentsSuspendedReason, undefined);

      assert.equal(
        await authSessionModel.countDocuments({
          userId: new Types.ObjectId(suspendActor.userId),
        }),
        0,
        "suspend must revoke tenant sessions",
      );
      assert.equal((await suspendActor.request("/v1/auth/me")).status, 401);
      const blockedLogin = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: {
          identifier: suspendActor.email,
          password: suspendActor.password,
        },
      });
      assert.equal(blockedLogin.status, 403);
      assert.equal(blockedLogin.json.message, BLOCKED_SIGN_IN_MESSAGE);
      assert.equal(await getPublicInvoiceService(suspendToken), null);

      const suspendAuditRows = await AuditLog.find({
        tenantId: new Types.ObjectId(suspendActor.tenantId),
        action: "business_suspended",
      }).lean();
      assert.equal(suspendAuditRows.length, 1);
      const suspendAudit = suspendAuditRows[0];
      assert.equal(suspendAudit.actorId?.toString(), superAdmin.userId);
      assert.equal(suspendAudit.actorRole, "super_admin");
      assert.equal(suspendAudit.targetType, "tenant");
      assert.equal(suspendAudit.targetId, suspendActor.tenantId);
      assert.equal(suspendAudit.summary, "Suspended Suspend Lifecycle Shop");
      assert.deepEqual(suspendAudit.metadata, { reason: "Fraud review" });
      assert.equal(suspendAudit.ip, "198.51.100.44");
      assert.equal(suspendAudit.userAgent, "admin-controls-test");

      // Repeating while suspended is a no-op that preserves the reason.
      const suspendRepeat = await superAdmin.request(
        `/v1/admin/businesses/${suspendActor.tenantId}/suspend`,
        {
          method: "POST",
          body: { reason: "Another reason", confirmation: "SUSPEND" },
        },
      );
      assertMutationResponse(suspendRepeat, {
        message: "Business was already suspended.",
        changed: false,
      });
      const afterRepeat = await tenantModel
        .findById(suspendActor.tenantId)
        .lean();
      assert.ok(afterRepeat);
      assert.equal(afterRepeat.suspendedReason, "Fraud review");
      assert.equal(
        afterRepeat.suspendedAt?.getTime(),
        firstSuspendedAt.getTime(),
      );
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(suspendActor.tenantId),
          action: "business_suspended",
        }),
        1,
      );

      // Invalid optional restore reason while suspended writes nothing.
      const invalidRestoreWhileSuspended = await superAdmin.request(
        `/v1/admin/businesses/${suspendActor.tenantId}/restore`,
        {
          method: "POST",
          body: { reason: "   ", confirmation: "RESTORE" },
        },
      );
      expectValidationError(
        invalidRestoreWhileSuspended,
        "reason",
        REASON_MESSAGE,
        "restore blank reason while suspended",
      );
      assert.ok(
        (await tenantModel.findById(suspendActor.tenantId).lean())
          ?.suspendedAt,
      );

      // Restore without reason clears only suspension fields.
      const restoreResponse = await request(
        baseUrl,
        `/v1/admin/businesses/${suspendActor.tenantId}/restore`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { confirmation: "RESTORE" },
        },
      );
      assertMutationResponse(restoreResponse, {
        message: "Business restored.",
        changed: true,
      });
      const restoredTenant = await tenantModel
        .findById(suspendActor.tenantId)
        .lean();
      assert.ok(restoredTenant);
      assert.equal(restoredTenant.suspendedAt, undefined);
      assert.equal(restoredTenant.suspendedReason, undefined);
      assert.equal(restoredTenant.suspendedBy, undefined);
      assert.equal(restoredTenant.paymentsSuspendedAt, undefined);
      assert.equal(restoredTenant.paymentsSuspendedReason, undefined);

      const restoredLogin = await request(baseUrl, "/v1/auth/login", {
        method: "POST",
        body: {
          identifier: suspendActor.email,
          password: suspendActor.password,
        },
      });
      assert.equal(restoredLogin.status, 200);
      const restoredPublicPage = await getPublicInvoiceService(suspendToken);
      assert.ok(restoredPublicPage);
      assert.equal(restoredPublicPage.number, "INV-SUSPEND-1");
      assert.equal(restoredPublicPage.onlinePaymentEnabled, true);

      const restoreAuditRows = await AuditLog.find({
        tenantId: new Types.ObjectId(suspendActor.tenantId),
        action: "business_restored",
      }).lean();
      assert.equal(restoreAuditRows.length, 1);
      assert.equal(restoreAuditRows[0].actorRole, "super_admin");
      assert.equal(restoreAuditRows[0].summary, "Restored Suspend Lifecycle Shop");
      assert.equal(restoreAuditRows[0].metadata, undefined);

      const restoreRepeat = await superAdmin.request(
        `/v1/admin/businesses/${suspendActor.tenantId}/restore`,
        { method: "POST", body: { confirmation: "RESTORE" } },
      );
      assertMutationResponse(restoreRepeat, {
        message: "Business was not suspended.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(suspendActor.tenantId),
          action: "business_restored",
        }),
        1,
      );

      // Restore with an optional reason records it in audit metadata only.
      await superAdmin.request(
        `/v1/admin/businesses/${suspendActor.tenantId}/suspend`,
        {
          method: "POST",
          body: { reason: "Second suspension", confirmation: "SUSPEND" },
        },
      );
      const restoreWithReason = await request(
        baseUrl,
        `/v1/admin/businesses/${suspendActor.tenantId}/restore`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { reason: "  Appeal approved  ", confirmation: "RESTORE" },
        },
      );
      assertMutationResponse(restoreWithReason, {
        message: "Business restored.",
        changed: true,
      });
      assert.equal(restoreWithReason.text.includes("Appeal approved"), false);
      const latestRestoreAudit = await AuditLog.findOne({
        tenantId: new Types.ObjectId(suspendActor.tenantId),
        action: "business_restored",
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(latestRestoreAudit);
      assert.deepEqual(latestRestoreAudit.metadata, {
        reason: "Appeal approved",
      });
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(suspendActor.tenantId),
          action: "business_restored",
        }),
        2,
      );

      // --- 4. Pause / resume online payments lifecycle -------------------
      const paymentsActor = await createTestActor({
        tenantName: "Payments Lifecycle Shop",
      });
      await tenantModel.updateOne(
        { _id: new Types.ObjectId(paymentsActor.tenantId) },
        {
          $set: {
            paystackSubaccountCode: "ACCT_payments_test",
            payoutAccount: {
              bankName: "Test Bank",
              accountNumber: "0123456789",
              accountName: "Payments Lifecycle Shop",
            },
          },
        },
      );
      const paymentsToken = await insertIssuedInvoice({
        tenantId: paymentsActor.tenantId,
        createdBy: paymentsActor.userId,
        number: "INV-PAYMENTS-1",
      });
      const publicBeforePause = await getPublicInvoiceService(paymentsToken);
      assert.ok(publicBeforePause);
      assert.equal(publicBeforePause.onlinePaymentEnabled, true);
      const paymentsSessionsBefore = await authSessionModel.countDocuments({
        userId: new Types.ObjectId(paymentsActor.userId),
      });
      assert.ok(paymentsSessionsBefore > 0);

      const pauseResponse = await request(
        baseUrl,
        `/v1/admin/businesses/${paymentsActor.tenantId}/payments/pause`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { reason: "  Risk review  ", confirmation: "PAUSE" },
          headers: {
            "user-agent": "admin-controls-test",
            "x-forwarded-for": "198.51.100.45",
          },
        },
      );
      assertMutationResponse(pauseResponse, {
        message: "Online payments paused.",
        changed: true,
      });
      assert.equal(pauseResponse.text.includes("Risk review"), false);
      assert.equal(pauseResponse.text.includes(paymentsActor.email), false);

      const pausedTenant = await tenantModel
        .findById(paymentsActor.tenantId)
        .lean();
      assert.ok(pausedTenant);
      assert.ok(pausedTenant.paymentsSuspendedAt instanceof Date);
      const firstPausedAt = pausedTenant.paymentsSuspendedAt;
      assert.equal(pausedTenant.paymentsSuspendedReason, "Risk review");
      assert.equal(pausedTenant.suspendedAt, undefined);
      assert.equal(pausedTenant.suspendedReason, undefined);
      assert.equal(pausedTenant.suspendedBy, undefined);

      // Access and sessions are untouched by an online-payments pause.
      assert.equal(
        await authSessionModel.countDocuments({
          userId: new Types.ObjectId(paymentsActor.userId),
        }),
        paymentsSessionsBefore,
      );
      assert.equal((await paymentsActor.request("/v1/auth/me")).status, 200);

      // Public page still renders with bank transfer; checkout is blocked.
      const publicWhilePaused =
        await getPublicInvoiceService(paymentsToken);
      assert.ok(publicWhilePaused);
      assert.equal(publicWhilePaused.number, "INV-PAYMENTS-1");
      assert.equal(publicWhilePaused.onlinePaymentEnabled, false);
      assert.equal(publicWhilePaused.business.bankAccount?.bankName, "Test Bank");
      const blockedCheckout = await initializeInvoicePaymentService(
        paymentsToken,
        "http://localhost:3900",
      );
      assert.deepEqual(blockedCheckout, {
        success: false,
        status: 403,
        message: PAUSED_PAYMENT_MESSAGE,
      });
      assert.equal(
        await paymentModel.countDocuments({
          invoiceId: publicWhilePaused
            ? new Types.ObjectId(
                (await invoiceModel.findOne({
                  tokenHash: invoiceTokenHash(paymentsToken),
                }))?._id.toString(),
              )
            : new Types.ObjectId(),
          status: "pending",
        }),
        0,
      );

      const pauseAuditRows = await AuditLog.find({
        tenantId: new Types.ObjectId(paymentsActor.tenantId),
        action: "business_payments_paused",
      }).lean();
      assert.equal(pauseAuditRows.length, 1);
      assert.equal(pauseAuditRows[0].actorId?.toString(), superAdmin.userId);
      assert.equal(pauseAuditRows[0].actorRole, "super_admin");
      assert.equal(pauseAuditRows[0].targetType, "tenant");
      assert.equal(pauseAuditRows[0].targetId, paymentsActor.tenantId);
      assert.equal(
        pauseAuditRows[0].summary,
        "Paused online payments for Payments Lifecycle Shop",
      );
      assert.deepEqual(pauseAuditRows[0].metadata, { reason: "Risk review" });
      assert.equal(pauseAuditRows[0].ip, "198.51.100.45");
      assert.equal(pauseAuditRows[0].userAgent, "admin-controls-test");

      const pauseRepeat = await superAdmin.request(
        `/v1/admin/businesses/${paymentsActor.tenantId}/payments/pause`,
        {
          method: "POST",
          body: { reason: "Different reason", confirmation: "PAUSE" },
        },
      );
      assertMutationResponse(pauseRepeat, {
        message: "Online payments were already paused.",
        changed: false,
      });
      const afterPauseRepeat = await tenantModel
        .findById(paymentsActor.tenantId)
        .lean();
      assert.ok(afterPauseRepeat);
      assert.equal(afterPauseRepeat.paymentsSuspendedReason, "Risk review");
      assert.equal(
        afterPauseRepeat.paymentsSuspendedAt?.getTime(),
        firstPausedAt.getTime(),
      );
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(paymentsActor.tenantId),
          action: "business_payments_paused",
        }),
        1,
      );

      // Resume without reason clears only the payment pause.
      const resumeResponse = await request(
        baseUrl,
        `/v1/admin/businesses/${paymentsActor.tenantId}/payments/resume`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { confirmation: "RESUME" },
        },
      );
      assertMutationResponse(resumeResponse, {
        message: "Online payments resumed.",
        changed: true,
      });
      const resumedTenant = await tenantModel
        .findById(paymentsActor.tenantId)
        .lean();
      assert.ok(resumedTenant);
      assert.equal(resumedTenant.paymentsSuspendedAt, undefined);
      assert.equal(resumedTenant.paymentsSuspendedReason, undefined);
      assert.equal(resumedTenant.suspendedAt, undefined);
      assert.equal(resumedTenant.suspendedReason, undefined);
      assert.equal(resumedTenant.suspendedBy, undefined);
      const publicAfterResume = await getPublicInvoiceService(paymentsToken);
      assert.ok(publicAfterResume);
      assert.equal(publicAfterResume.onlinePaymentEnabled, true);

      const resumeAuditRows = await AuditLog.find({
        tenantId: new Types.ObjectId(paymentsActor.tenantId),
        action: "business_payments_resumed",
      }).lean();
      assert.equal(resumeAuditRows.length, 1);
      assert.equal(resumeAuditRows[0].actorRole, "super_admin");
      assert.equal(
        resumeAuditRows[0].summary,
        "Resumed online payments for Payments Lifecycle Shop",
      );
      assert.equal(resumeAuditRows[0].metadata, undefined);

      const resumeRepeat = await superAdmin.request(
        `/v1/admin/businesses/${paymentsActor.tenantId}/payments/resume`,
        { method: "POST", body: { confirmation: "RESUME" } },
      );
      assertMutationResponse(resumeRepeat, {
        message: "Online payments were not paused.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(paymentsActor.tenantId),
          action: "business_payments_resumed",
        }),
        1,
      );

      // Resume with an optional reason records it in audit metadata only.
      await superAdmin.request(
        `/v1/admin/businesses/${paymentsActor.tenantId}/payments/pause`,
        {
          method: "POST",
          body: { reason: "Second pause", confirmation: "PAUSE" },
        },
      );
      const resumeWithReason = await request(
        baseUrl,
        `/v1/admin/businesses/${paymentsActor.tenantId}/payments/resume`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { reason: "  Support approved  ", confirmation: "RESUME" },
        },
      );
      assertMutationResponse(resumeWithReason, {
        message: "Online payments resumed.",
        changed: true,
      });
      assert.equal(resumeWithReason.text.includes("Support approved"), false);
      const latestResumeAudit = await AuditLog.findOne({
        tenantId: new Types.ObjectId(paymentsActor.tenantId),
        action: "business_payments_resumed",
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(latestResumeAudit);
      assert.deepEqual(latestResumeAudit.metadata, {
        reason: "Support approved",
      });
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(paymentsActor.tenantId),
          action: "business_payments_resumed",
        }),
        2,
      );

      // Direct-service contract and concurrency hardening.
      const serviceActor = {
        actorId: superAdmin.userId,
        actorRole: "super_admin" as const,
      };
      assert.deepEqual(
        await pauseTenantPaymentsService({
          tenantId: paymentsActor.tenantId,
          reason: "   ",
          actor: serviceActor,
        }),
        { success: false, status: 400, message: REASON_MESSAGE },
      );
      assert.deepEqual(
        await pauseTenantPaymentsService({
          tenantId: "not-an-id",
          reason: "Valid reason",
          actor: serviceActor,
        }),
        { success: false, status: 404, message: "Business not found." },
      );
      assert.deepEqual(
        await pauseTenantPaymentsService({
          tenantId: missingTenantId,
          reason: "Valid reason",
          actor: serviceActor,
        }),
        { success: false, status: 404, message: "Business not found." },
      );
      assert.deepEqual(
        await resumeTenantPaymentsService({
          tenantId: paymentsActor.tenantId,
          reason: "   ",
          actor: serviceActor,
        }),
        { success: false, status: 400, message: REASON_MESSAGE },
      );
      assert.deepEqual(
        await resumeTenantPaymentsService({
          tenantId: missingTenantId,
          actor: serviceActor,
        }),
        { success: false, status: 404, message: "Business not found." },
      );
      assert.deepEqual(
        await restoreTenantService({
          tenantId: missingTenantId,
          reason: "   ",
          actor: serviceActor,
        }),
        { success: false, status: 400, message: REASON_MESSAGE },
      );
      assert.deepEqual(
        await restoreTenantService({
          tenantId: "not-an-id",
          actor: serviceActor,
        }),
        { success: false, status: 404, message: "Business not found." },
      );

      const concurrentActor = await createTestActor({
        tenantName: "Concurrent Controls Shop",
      });
      const concurrentPauses = await Promise.all([
        pauseTenantPaymentsService({
          tenantId: concurrentActor.tenantId,
          reason: "Concurrent pause A",
          actor: serviceActor,
        }),
        pauseTenantPaymentsService({
          tenantId: concurrentActor.tenantId,
          reason: "Concurrent pause B",
          actor: serviceActor,
        }),
      ]);
      assert.deepEqual(
        concurrentPauses.map((result) =>
          result.success ? result.changed : "failed",
        ).sort(),
        [false, true],
      );
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(concurrentActor.tenantId),
          action: "business_payments_paused",
        }),
        1,
      );
      const concurrentResumes = await Promise.all([
        resumeTenantPaymentsService({
          tenantId: concurrentActor.tenantId,
          actor: serviceActor,
        }),
        resumeTenantPaymentsService({
          tenantId: concurrentActor.tenantId,
          actor: serviceActor,
        }),
      ]);
      assert.deepEqual(
        concurrentResumes.map((result) =>
          result.success ? result.changed : "failed",
        ).sort(),
        [false, true],
      );
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(concurrentActor.tenantId),
          action: "business_payments_resumed",
        }),
        1,
      );
      const concurrentSuspends = await Promise.all([
        suspendTenantService({
          tenantId: concurrentActor.tenantId,
          reason: "Concurrent suspend A",
          actor: serviceActor,
        }),
        suspendTenantService({
          tenantId: concurrentActor.tenantId,
          reason: "Concurrent suspend B",
          actor: serviceActor,
        }),
      ]);
      assert.deepEqual(
        concurrentSuspends.map((result) =>
          result.success ? result.changed : "failed",
        ).sort(),
        [false, true],
      );
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(concurrentActor.tenantId),
          action: "business_suspended",
        }),
        1,
      );
      const concurrentRestores = await Promise.all([
        restoreTenantService({
          tenantId: concurrentActor.tenantId,
          actor: serviceActor,
        }),
        restoreTenantService({
          tenantId: concurrentActor.tenantId,
          actor: serviceActor,
        }),
      ]);
      assert.deepEqual(
        concurrentRestores.map((result) =>
          result.success ? result.changed : "failed",
        ).sort(),
        [false, true],
      );
      assert.equal(
        await AuditLog.countDocuments({
          tenantId: new Types.ObjectId(concurrentActor.tenantId),
          action: "business_restored",
        }),
        1,
      );

      // --- 5. State independence and derived standing --------------------
      const pauseFirst = await createTestActor({
        tenantName: "Pause First Shop",
      });
      const pauseFirstBase = `/v1/admin/businesses/${pauseFirst.tenantId}`;
      assertMutationResponse(
        await superAdmin.request(`${pauseFirstBase}/payments/pause`, {
          method: "POST",
          body: { reason: "Pause first pause", confirmation: "PAUSE" },
        }),
        { message: "Online payments paused.", changed: true },
      );
      assertMutationResponse(
        await superAdmin.request(`${pauseFirstBase}/suspend`, {
          method: "POST",
          body: { reason: "Pause first suspend", confirmation: "SUSPEND" },
        }),
        { message: "Business suspended.", changed: true },
      );
      const pauseFirstBoth = await tenantModel
        .findById(pauseFirst.tenantId)
        .lean();
      assert.ok(pauseFirstBoth);
      assert.ok(pauseFirstBoth.suspendedAt);
      assert.ok(pauseFirstBoth.paymentsSuspendedAt);
      assert.equal(pauseFirstBoth.suspendedReason, "Pause first suspend");
      assert.equal(
        pauseFirstBoth.paymentsSuspendedReason,
        "Pause first pause",
      );

      const detailBoth = await adminStaff.request(
        `/v1/admin/businesses/${pauseFirst.tenantId}`,
      );
      assert.equal(detailBoth.status, 200);
      assert.equal(detailBoth.json.body.business.status, "suspended");
      assert.equal(typeof detailBoth.json.body.business.suspendedAt, "string");
      assert.equal(
        detailBoth.json.body.business.suspendedReason,
        "Pause first suspend",
      );
      assert.deepEqual(detailBoth.json.body.business.suspendedBy, {
        id: superAdmin.userId,
        name: "Test Staff",
      });
      assert.equal(
        typeof detailBoth.json.body.business.paymentsSuspendedAt,
        "string",
      );
      assert.equal(
        detailBoth.json.body.business.paymentsSuspendedReason,
        "Pause first pause",
      );

      const suspendedList = await adminStaff.request(
        "/v1/admin/businesses?status=suspended&limit=100",
      );
      assert.ok(
        suspendedList.json.body.items.some(
          (item: any) => item.id === pauseFirst.tenantId,
        ),
      );
      const pausedList = await adminStaff.request(
        "/v1/admin/businesses?status=payments_paused&limit=100",
      );
      assert.equal(
        pausedList.json.body.items.some(
          (item: any) => item.id === pauseFirst.tenantId,
        ),
        false,
        "suspended wins the derived status filter",
      );
      const activeList = await adminStaff.request(
        "/v1/admin/businesses?status=active&limit=100",
      );
      assert.equal(
        activeList.json.body.items.some(
          (item: any) => item.id === pauseFirst.tenantId,
        ),
        false,
      );

      // Resume while suspended clears only the payments pause.
      assertMutationResponse(
        await superAdmin.request(`${pauseFirstBase}/payments/resume`, {
          method: "POST",
          body: { confirmation: "RESUME" },
        }),
        { message: "Online payments resumed.", changed: true },
      );
      const pauseFirstAfterResume = await tenantModel
        .findById(pauseFirst.tenantId)
        .lean();
      assert.ok(pauseFirstAfterResume);
      assert.ok(pauseFirstAfterResume.suspendedAt);
      assert.equal(pauseFirstAfterResume.paymentsSuspendedAt, undefined);
      const detailAfterResume = await adminStaff.request(
        `/v1/admin/businesses/${pauseFirst.tenantId}`,
      );
      assert.equal(detailAfterResume.json.body.business.status, "suspended");

      assertMutationResponse(
        await superAdmin.request(`${pauseFirstBase}/restore`, {
          method: "POST",
          body: { reason: "Restored after checks", confirmation: "RESTORE" },
        }),
        { message: "Business restored.", changed: true },
      );
      const pauseFirstFinal = await tenantModel
        .findById(pauseFirst.tenantId)
        .lean();
      assert.ok(pauseFirstFinal);
      assert.equal(pauseFirstFinal.suspendedAt, undefined);
      assert.equal(pauseFirstFinal.paymentsSuspendedAt, undefined);
      const activeAfter = await adminStaff.request(
        "/v1/admin/businesses?status=active&limit=100",
      );
      assert.ok(
        activeAfter.json.body.items.some(
          (item: any) => item.id === pauseFirst.tenantId,
        ),
      );

      // Suspend first, then pause, then restore: the payments pause survives.
      const suspendFirst = await createTestActor({
        tenantName: "Suspend First Shop",
      });
      const suspendFirstBase = `/v1/admin/businesses/${suspendFirst.tenantId}`;
      assertMutationResponse(
        await superAdmin.request(`${suspendFirstBase}/suspend`, {
          method: "POST",
          body: { reason: "Suspend first suspend", confirmation: "SUSPEND" },
        }),
        { message: "Business suspended.", changed: true },
      );
      assertMutationResponse(
        await superAdmin.request(`${suspendFirstBase}/payments/pause`, {
          method: "POST",
          body: { reason: "Suspend first pause", confirmation: "PAUSE" },
        }),
        { message: "Online payments paused.", changed: true },
      );
      assertMutationResponse(
        await superAdmin.request(`${suspendFirstBase}/restore`, {
          method: "POST",
          body: { confirmation: "RESTORE" },
        }),
        { message: "Business restored.", changed: true },
      );
      const suspendFirstPaused = await tenantModel
        .findById(suspendFirst.tenantId)
        .lean();
      assert.ok(suspendFirstPaused);
      assert.equal(suspendFirstPaused.suspendedAt, undefined);
      assert.ok(suspendFirstPaused.paymentsSuspendedAt);
      assert.equal(
        suspendFirstPaused.paymentsSuspendedReason,
        "Suspend first pause",
      );
      const detailPaused = await adminStaff.request(
        `/v1/admin/businesses/${suspendFirst.tenantId}`,
      );
      assert.equal(detailPaused.json.body.business.status, "payments_paused");
      const pausedListAgain = await adminStaff.request(
        "/v1/admin/businesses?status=payments_paused&limit=100",
      );
      assert.ok(
        pausedListAgain.json.body.items.some(
          (item: any) => item.id === suspendFirst.tenantId,
        ),
      );
      assertMutationResponse(
        await superAdmin.request(`${suspendFirstBase}/payments/resume`, {
          method: "POST",
          body: { confirmation: "RESUME" },
        }),
        { message: "Online payments resumed.", changed: true },
      );
      const suspendFirstFinal = await tenantModel
        .findById(suspendFirst.tenantId)
        .lean();
      assert.ok(suspendFirstFinal);
      assert.equal(suspendFirstFinal.suspendedAt, undefined);
      assert.equal(suspendFirstFinal.paymentsSuspendedAt, undefined);

      // --- 6. Audit visibility and safety --------------------------------
      const pausedAuditRead = await adminStaff.request(
        "/v1/admin/audit?action=business_payments_paused&limit=100",
      );
      assert.equal(pausedAuditRead.status, 200);
      assert.equal(
        pausedAuditRead.headers.get("cache-control"),
        "no-store",
      );
      assert.ok(pausedAuditRead.json.body.items.length >= 1);
      for (const item of pausedAuditRead.json.body.items) {
        assert.equal(item.action, "business_payments_paused");
      }

      const resumedAuditRead = await adminStaff.request(
        "/v1/admin/audit?action=business_payments_resumed&limit=100",
      );
      assert.equal(resumedAuditRead.status, 200);
      assert.ok(resumedAuditRead.json.body.items.length >= 1);
      for (const item of resumedAuditRead.json.body.items) {
        assert.equal(item.action, "business_payments_resumed");
      }

      const platformAudit = await adminStaff.request(
        "/v1/admin/audit?group=platform&limit=100",
      );
      assert.equal(platformAudit.status, 200);
      const platformActions = [
        "admin_users_listed",
        "admin_tenant_audit_viewed",
        "admin_overview_viewed",
        "admin_businesses_listed",
        "admin_business_viewed",
        "admin_platform_audit_viewed",
        "admin_operations_viewed",
        "admin_webhook_events_viewed",
        "admin_granted",
        "business_suspended",
        "business_restored",
        "business_payments_paused",
        "business_payments_resumed",
      ];
      for (const item of platformAudit.json.body.items) {
        assert.ok(
          platformActions.includes(item.action),
          `unexpected platform action ${item.action}`,
        );
      }
      assert.ok(
        platformAudit.json.body.items.some(
          (item: any) =>
            item.action === "business_payments_paused" &&
            item.tenant?.id === paymentsActor.tenantId,
        ),
      );
      assert.ok(
        platformAudit.json.body.items.some(
          (item: any) =>
            item.action === "business_payments_resumed" &&
            item.tenant?.id === paymentsActor.tenantId,
        ),
      );

      const tenantAuditRead = await adminStaff.request(
        `/v1/admin/audit?tenantId=${pauseFirst.tenantId}&limit=100`,
      );
      assert.equal(tenantAuditRead.status, 200);
      const tenantAuditActions = new Set(
        tenantAuditRead.json.body.items.map((item: any) => item.action),
      );
      for (const action of [
        "business_suspended",
        "business_restored",
        "business_payments_paused",
        "business_payments_resumed",
      ]) {
        assert.ok(
          tenantAuditActions.has(action),
          `tenant audit should include ${action}`,
        );
      }
      for (const item of tenantAuditRead.json.body.items) {
        assert.deepEqual(item.tenant, {
          id: pauseFirst.tenantId,
          name: "Pause First Shop",
        });
      }
      const transitionItems = tenantAuditRead.json.body.items.filter(
        (item: any) =>
          [
            "business_suspended",
            "business_restored",
            "business_payments_paused",
            "business_payments_resumed",
          ].includes(item.action),
      );
      for (const item of transitionItems) {
        if (item.metadata !== undefined) {
          assert.deepEqual(Object.keys(item.metadata), ["reason"]);
          assert.equal(typeof item.metadata.reason, "string");
        }
      }

      // Long reason: tenant field stores 300 chars, audit metadata caps at 200.
      const longReasonActor = await createTestActor({
        tenantName: "Long Reason Shop",
      });
      const longReason = "L".repeat(300);
      const longReasonResponse = await request(
        baseUrl,
        `/v1/admin/businesses/${longReasonActor.tenantId}/suspend`,
        {
          method: "POST",
          cookie: superAdmin.cookie,
          body: { reason: longReason, confirmation: "SUSPEND" },
        },
      );
      assertMutationResponse(longReasonResponse, {
        message: "Business suspended.",
        changed: true,
      });
      assert.equal(longReasonResponse.text.includes(longReason), false);
      const longReasonTenant = await tenantModel
        .findById(longReasonActor.tenantId)
        .lean();
      assert.ok(longReasonTenant);
      assert.equal(longReasonTenant.suspendedReason?.length, 300);
      assert.equal(longReasonTenant.suspendedReason, longReason);
      const longReasonAudit = await AuditLog.findOne({
        tenantId: new Types.ObjectId(longReasonActor.tenantId),
        action: "business_suspended",
      }).lean();
      assert.ok(longReasonAudit);
      assert.equal(longReasonAudit.metadata?.reason?.length, 200);
      assert.equal(
        longReasonAudit.metadata?.reason,
        `${"L".repeat(199)}…`,
      );
      const longReasonSerialized = JSON.stringify(longReasonAudit);
      assert.equal(
        longReasonSerialized.includes("password"),
        false,
        "audit row must not contain credentials",
      );
      assert.equal(
        longReasonSerialized.includes(superAdmin.cookie),
        false,
      );

      // Mutation responses never leak owner PII or secrets; checked response
      // shapes above are exact `{ success, message, body: { changed } }`.
      const finalSerialized = JSON.stringify(pauseResponse.json);
      for (const forbidden of [
        paymentsActor.email,
        paymentsActor.password,
        "Risk review",
        "ACCT_payments_test",
      ]) {
        assert.equal(
          finalSerialized.includes(forbidden),
          false,
          `mutation response leaked ${forbidden}`,
        );
      }
    });
  } finally {
    await db.close();
  }
});
