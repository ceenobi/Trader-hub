import assert from "node:assert/strict";
import { Types } from "mongoose";
import { test } from "node:test";
import { connectTestDb } from "./test-db.js";

const REASON_MESSAGE = "Enter a reason of up to 300 characters.";

type SupportRoute = {
  name: string;
  path: (id: string) => string;
  confirmation: string;
  validBody: { reason: string; confirmation: string };
  idField: "eventId" | "emailId" | "tenantId";
  invalidIdMessage: string;
  notFoundId: (validId: string) => string;
  notFoundMessage: string;
};

const SUPPORT_ROUTES: SupportRoute[] = [
  {
    name: "webhook retry",
    path: (id) => `/v1/admin/webhook-events/${id}/retry`,
    confirmation: "RETRY",
    validBody: { reason: "Stuck delivery", confirmation: "RETRY" },
    idField: "eventId",
    invalidIdMessage: "Choose a valid webhook event",
    notFoundId: () => new Types.ObjectId().toString(),
    notFoundMessage: "Webhook event not found.",
  },
  {
    name: "email retry",
    path: (id) => `/v1/admin/email-queue/${id}/retry`,
    confirmation: "RETRY",
    validBody: { reason: "Stuck delivery", confirmation: "RETRY" },
    idField: "emailId",
    invalidIdMessage: "Choose a valid email",
    notFoundId: () => new Types.ObjectId().toString(),
    notFoundMessage: "Email queue entry not found.",
  },
  {
    name: "subscription reconcile",
    path: (id) =>
      `/v1/admin/businesses/${id}/subscription/reconcile`,
    confirmation: "RECONCILE",
    validBody: { reason: "Date drift", confirmation: "RECONCILE" },
    idField: "tenantId",
    invalidIdMessage: "Choose a valid business",
    notFoundId: () => new Types.ObjectId().toString(),
    notFoundMessage: "Business not found.",
  },
  {
    name: "subscription apply payment",
    path: (id) =>
      `/v1/admin/businesses/${id}/subscription/apply-payment`,
    confirmation: "APPLY",
    validBody: { reason: "Payment not applied", confirmation: "APPLY" },
    idField: "tenantId",
    invalidIdMessage: "Choose a valid business",
    notFoundId: () => new Types.ObjectId().toString(),
    notFoundMessage: "Business not found.",
  },
];

/**
 * End-to-end contract for the Phase 3 super-admin support actions: local
 * webhook retry, email retry/requeue and subscription/trial repair.
 */
test("admin support actions: access, validation, local-only repairs, idempotency, and audit safety", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createTestActor, createTestStaffActor, request, withServer },
      { default: authUserModel },
      { default: memberModel },
      { default: AuditLog },
      { default: invoiceModel },
      { default: paymentModel },
      { default: subscriptionModel },
      { default: subscriptionPaymentModel },
      { default: EmailQueue },
      { default: notificationModel },
      { WebhookEvent },
      {
        ADMIN_2FA_REQUIRED_CODE,
        ADMIN_2FA_REQUIRED_MESSAGE,
        ADMIN_ACCESS_DENIED_MESSAGE,
        ADMIN_SUPER_ADMIN_REQUIRED_CODE,
        ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE,
        GENERIC_ACCESS_DENIED_MESSAGE,
      },
      { BILLING_PLANS },
      { getTrialEndsAt },
      fixtures,
    ] = await Promise.all([
      import("./http-harness.js"),
      import("../models/auth-user.model.js"),
      import("../models/member.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("../models/subscription.model.js"),
      import("../models/subscription-payment.model.js"),
      import("../models/email.model.js"),
      import("../models/notification.model.js"),
      import("../models/webhook-event.model.js"),
      import("../libs/auth-messages.js"),
      import("../types/subscription.js"),
      import("../libs/trial.js"),
      import("./fixtures.js"),
    ]);

    const SUPPORT_AUDIT_ACTIONS = [
      "webhook_event_retried",
      "email_queue_retried",
      "subscription_repaired",
    ] as const;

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

      const post = (
        actor: { cookie: string },
        path: string,
        body: unknown,
        headers?: Record<string, string>,
      ) =>
        request(baseUrl, path, {
          method: "POST",
          cookie: actor.cookie,
          body,
          ...(headers && { headers }),
        });

      const supportAuditCount = (extra: Record<string, unknown> = {}) =>
        AuditLog.countDocuments({
          action: { $in: [...SUPPORT_AUDIT_ACTIONS] },
          ...extra,
        });

      // --- 1. Access matrix ----------------------------------------------
      const accessBinary = await fixtures.makeUser();
      const accessTenant = await fixtures.makeTenant({
        owner: accessBinary._id,
        name: "Access Target Shop",
      });
      const accessEvent = await WebhookEvent.create({
        provider: "paystack",
        eventType: "charge.success",
        reference: `ACC-${new Types.ObjectId().toString()}`,
        tenantId: accessTenant._id,
        outcome: "error",
      });
      const accessEmail = await EmailQueue.create({
        tenantId: accessTenant._id,
        to: "access-target@example.com",
        subject: "Access target",
        html: "<p>Access</p>",
        status: "failed",
        retryCount: 5,
        maxRetries: 5,
        lastError: "boom",
      });
      await subscriptionModel.create({
        tenant: accessTenant._id,
        provider: "paystack",
        planId: "monthly",
        status: "active",
        providerSubscriptionCode: `SUB-ACC-${new Types.ObjectId().toString()}`,
        currentPeriodEnd: new Date(Date.now() - 60_000),
      });

      const accessIds: Record<SupportRoute["idField"], string> = {
        eventId: accessEvent._id.toString(),
        emailId: accessEmail._id.toString(),
        tenantId: accessTenant._id.toString(),
      };
      const trader = await createTestActor({
        tenantName: "Trader Without Admin Access",
      });

      for (const route of SUPPORT_ROUTES) {
        const path = route.path(accessIds[route.idField]);

        const anonymous = await request(baseUrl, path, {
          method: "POST",
          body: route.validBody,
        });
        assert.equal(anonymous.status, 401, `${route.name} anonymous`);
        assert.equal(anonymous.headers.get("cache-control"), "no-store");

        const traderResponse = await trader.request(path, {
          method: "POST",
          body: route.validBody,
        });
        assert.equal(traderResponse.status, 403, `${route.name} trader`);
        assert.equal(
          traderResponse.json.message,
          ADMIN_ACCESS_DENIED_MESSAGE,
        );
        assert.equal(traderResponse.headers.get("cache-control"), "no-store");

        const adminResponse = await adminStaff.request(path, {
          method: "POST",
          body: route.validBody,
        });
        assert.equal(adminResponse.status, 403, `${route.name} admin`);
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
        assert.equal(no2faResponse.status, 403, `${route.name} no 2FA`);
        assert.equal(no2faResponse.json.message, ADMIN_2FA_REQUIRED_MESSAGE);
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
          `${route.name} suspended staff`,
        );
        assert.equal(
          suspendedResponse.json.message,
          GENERIC_ACCESS_DENIED_MESSAGE,
        );

        const memberResponse = await staffWithMember.request(path, {
          method: "POST",
          body: route.validBody,
        });
        assert.equal(
          memberResponse.status,
          403,
          `${route.name} member row`,
        );
        assert.equal(
          memberResponse.json.message,
          ADMIN_ACCESS_DENIED_MESSAGE,
        );
      }

      // Role gate runs before param/body validation.
      for (const route of SUPPORT_ROUTES) {
        const adminMalformed = await post(
          adminStaff,
          route.path("not-an-id"),
          {},
        );
        assert.equal(adminMalformed.status, 403, route.name);
        assert.equal(
          adminMalformed.json.message,
          ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE,
        );
        const superMalformed = await post(
          superAdmin,
          route.path("not-an-id"),
          {},
        );
        assert.equal(superMalformed.status, 400, route.name);
      }

      // Denied calls changed nothing and wrote no support audit row.
      assert.equal(
        (await WebhookEvent.findById(accessEvent._id).lean())?.outcome,
        "error",
      );
      const untouchedEmail = await EmailQueue.findById(accessEmail._id).lean();
      assert.equal(untouchedEmail?.status, "failed");
      assert.equal(untouchedEmail?.retryCount, 5);
      const untouchedSub = await subscriptionModel
        .findOne({ tenant: accessTenant._id })
        .lean();
      assert.equal(untouchedSub?.status, "active");
      assert.equal(await supportAuditCount(), 0);

      // --- 2. Validation and unknown ids ---------------------------------
      const missingId = () => new Types.ObjectId().toString();
      const validationAuditBefore = await supportAuditCount();

      for (const route of SUPPORT_ROUTES) {
        const validTargetId = missingId();
        const path = route.path(validTargetId);

        const unknownKey = await post(superAdmin, path, {
          ...route.validBody,
          extra: true,
        });
        expectValidationError(
          unknownKey,
          "",
          'Unrecognized key: "extra"',
          `${route.name} unknown key`,
        );

        const blankReason = await post(superAdmin, path, {
          reason: "   ",
          confirmation: route.confirmation,
        });
        expectValidationError(
          blankReason,
          "reason",
          REASON_MESSAGE,
          `${route.name} blank reason`,
        );

        const missingReason = await post(superAdmin, path, {
          confirmation: route.confirmation,
        });
        expectValidationError(
          missingReason,
          "reason",
          REASON_MESSAGE,
          `${route.name} missing reason`,
        );

        const longReason = await post(superAdmin, path, {
          reason: "r".repeat(301),
          confirmation: route.confirmation,
        });
        expectValidationError(
          longReason,
          "reason",
          REASON_MESSAGE,
          `${route.name} over-300 reason`,
        );

        const wrongTypeReason = await post(superAdmin, path, {
          reason: 123,
          confirmation: route.confirmation,
        });
        assert.equal(wrongTypeReason.status, 400, route.name);

        const missingConfirmation = await post(superAdmin, path, {
          reason: "Valid reason",
        });
        expectValidationError(
          missingConfirmation,
          "confirmation",
          `Type ${route.confirmation} to confirm.`,
          `${route.name} missing confirmation`,
        );

        const wrongCase = await post(superAdmin, path, {
          reason: "Valid reason",
          confirmation: route.confirmation.toLowerCase(),
        });
        expectValidationError(
          wrongCase,
          "confirmation",
          `Type ${route.confirmation} to confirm.`,
          `${route.name} lowercase confirmation`,
        );

        const wrongTypeConfirmation = await post(superAdmin, path, {
          reason: "Valid reason",
          confirmation: true,
        });
        assert.equal(wrongTypeConfirmation.status, 400, route.name);

        const malformedId = await post(
          superAdmin,
          route.path("not-an-id"),
          route.validBody,
        );
        expectValidationError(
          malformedId,
          route.idField,
          route.invalidIdMessage,
          `${route.name} malformed id`,
        );

        const unknownTarget = await post(
          superAdmin,
          route.path(route.notFoundId(validTargetId)),
          route.validBody,
        );
        assert.equal(
          unknownTarget.status,
          404,
          `${route.name} unknown target`,
        );
        assert.deepEqual(unknownTarget.json, {
          success: false,
          message: route.notFoundMessage,
        });
        assert.equal(unknownTarget.headers.get("cache-control"), "no-store");
      }

      assert.equal(
        await supportAuditCount(),
        validationAuditBefore,
        "validation failures and 404s must write no audit row",
      );

      // --- 3. Webhook retry: invoice payment -----------------------------
      const invoiceOwner = await fixtures.makeUser();
      const invoiceTenant = await fixtures.makeTenant({
        owner: invoiceOwner._id,
        name: "Webhook Invoice Shop",
      });
      const invoice = await fixtures.makeInvoice({
        tenantId: invoiceTenant._id,
        storeId: new Types.ObjectId(),
        createdBy: invoiceOwner._id,
        totalKobo: 120_000,
        status: "sent",
      });
      const invoiceReference = `INV-RETRY-${new Types.ObjectId().toString()}`;
      await paymentModel.create({
        tenantId: invoiceTenant._id,
        invoiceId: invoice._id,
        provider: "paystack",
        reference: invoiceReference,
        amountKobo: 120_000,
        status: "pending",
      });
      const invoiceEvent = await WebhookEvent.create({
        provider: "paystack",
        eventType: "charge.success",
        reference: invoiceReference,
        tenantId: invoiceTenant._id,
        outcome: "error",
      });

      const invoiceReplay = await post(
        superAdmin,
        `/v1/admin/webhook-events/${invoiceEvent._id.toString()}/retry`,
        { reason: "  Stuck delivery  ", confirmation: "RETRY" },
        {
          "user-agent": "admin-support-test",
          "x-forwarded-for": "198.51.100.60",
        },
      );
      assertMutationResponse(invoiceReplay, {
        message: "Webhook delivery replayed locally.",
        changed: true,
      });
      for (const secret of [
        "Stuck delivery",
        invoiceOwner.email,
        invoiceReference,
      ]) {
        assert.equal(
          invoiceReplay.text.includes(secret),
          false,
          `webhook retry response must not include ${secret}`,
        );
      }

      const [paidInvoice, succeededPayment] = await Promise.all([
        invoiceModel.findById(invoice._id).lean(),
        paymentModel.findOne({ reference: invoiceReference }).lean(),
      ]);
      assert.equal(paidInvoice?.status, "paid");
      assert.equal(paidInvoice?.amountPaidKobo, 120_000);
      assert.equal(paidInvoice?.balanceKobo, 0);
      assert.equal(succeededPayment?.status, "succeeded");
      assert.equal(succeededPayment?.channel, "paystack");

      const invoiceReplayAudits = await AuditLog.find({
        action: "webhook_event_retried",
        targetId: invoiceEvent._id.toString(),
      }).lean();
      assert.equal(invoiceReplayAudits.length, 1);
      const invoiceReplayAudit = invoiceReplayAudits[0];
      assert.equal(invoiceReplayAudit.actorId?.toString(), superAdmin.userId);
      assert.equal(invoiceReplayAudit.actorRole, "super_admin");
      assert.equal(
        invoiceReplayAudit.tenantId?.toString(),
        invoiceTenant._id.toString(),
      );
      assert.equal(invoiceReplayAudit.targetType, "webhook_event");
      assert.deepEqual(invoiceReplayAudit.metadata, {
        reason: "Stuck delivery",
        eventType: "charge.success",
        reference: invoiceReference,
        outcome: "applied",
        processor: "invoice",
      });
      assert.equal(invoiceReplayAudit.ip, "198.51.100.60");
      assert.equal(invoiceReplayAudit.userAgent, "admin-support-test");

      // Local replay suppresses processor side effects: no receipt email and
      // no second `payment_recorded` audit row.
      assert.equal(
        await EmailQueue.countDocuments({ tenantId: invoiceTenant._id }),
        0,
        "webhook replay must not queue a receipt email",
      );
      assert.equal(
        await AuditLog.countDocuments({
          action: "payment_recorded",
          targetId: succeededPayment!._id.toString(),
        }),
        0,
        "webhook replay must not write a processor audit row",
      );

      const invoiceReplayRepeat = await post(
        superAdmin,
        `/v1/admin/webhook-events/${invoiceEvent._id.toString()}/retry`,
        { reason: "Again", confirmation: "RETRY" },
      );
      assertMutationResponse(invoiceReplayRepeat, {
        message: "This payment was already processed locally.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "webhook_event_retried",
          targetId: invoiceEvent._id.toString(),
        }),
        1,
      );

      // --- 4. Webhook retry: subscription payment ------------------------
      const subOwner = await fixtures.makeUser();
      const subTenant = await fixtures.makeTenant({
        owner: subOwner._id,
        name: "Webhook Subscription Shop",
      });
      await subscriptionModel.create({
        tenant: subTenant._id,
        provider: "paystack",
        planId: "monthly",
        status: "pending",
        providerSubscriptionCode: `SUB-PEND-${new Types.ObjectId().toString()}`,
      });
      const subReference = `SUB-RETRY-${new Types.ObjectId().toString()}`;
      await subscriptionPaymentModel.create({
        tenant: subTenant._id,
        user: subOwner._id,
        planId: "monthly",
        provider: "paystack",
        reference: subReference,
        amount: BILLING_PLANS.monthly.amount,
        currency: "NGN",
        status: "pending",
      });
      const subEvent = await WebhookEvent.create({
        provider: "paystack",
        eventType: "charge.success",
        reference: subReference,
        tenantId: subTenant._id,
        outcome: "error",
      });

      const subReplay = await post(
        superAdmin,
        `/v1/admin/webhook-events/${subEvent._id.toString()}/retry`,
        { reason: "Activation missed", confirmation: "RETRY" },
      );
      assertMutationResponse(subReplay, {
        message: "Webhook delivery replayed locally.",
        changed: true,
      });
      const [activatedSub, activatedPayment] = await Promise.all([
        subscriptionModel.findOne({ tenant: subTenant._id }).lean(),
        subscriptionPaymentModel
          .findOne({ reference: subReference })
          .lean(),
      ]);
      assert.equal(activatedSub?.status, "active");
      assert.equal(activatedSub?.planId, "monthly");
      assert.equal(activatedSub?.willRenew, true);
      assert.equal(activatedSub?.lastPaymentReference, subReference);
      assert.ok(
        activatedSub?.currentPeriodEnd instanceof Date &&
          activatedSub.currentPeriodEnd.getTime() > Date.now(),
      );
      assert.equal(activatedPayment?.status, "succeeded");
      assert.ok(
        activatedPayment?.periodEnd instanceof Date &&
          activatedPayment.periodEnd.getTime() > Date.now(),
      );
      const subReplayAudit = await AuditLog.findOne({
        action: "webhook_event_retried",
        targetId: subEvent._id.toString(),
      }).lean();
      assert.deepEqual(subReplayAudit?.metadata, {
        reason: "Activation missed",
        eventType: "charge.success",
        reference: subReference,
        outcome: "applied",
        processor: "subscription",
      });
      assert.equal(
        await notificationModel.countDocuments({ tenantId: subTenant._id }),
        0,
        "webhook replay must not create a payment notification",
      );
      const subReplayRepeat = await post(
        superAdmin,
        `/v1/admin/webhook-events/${subEvent._id.toString()}/retry`,
        { reason: "Again", confirmation: "RETRY" },
      );
      assertMutationResponse(subReplayRepeat, {
        message: "This payment was already processed locally.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "webhook_event_retried",
          targetId: subEvent._id.toString(),
        }),
        1,
      );

      // --- 5. Webhook retry: refusals and no-ops -------------------------
      const successEvent = await WebhookEvent.create({
        provider: "paystack",
        eventType: "charge.success",
        reference: invoiceReference,
        tenantId: invoiceTenant._id,
        outcome: "applied",
      });
      const notFailed = await post(
        superAdmin,
        `/v1/admin/webhook-events/${successEvent._id.toString()}/retry`,
        { reason: "Retry", confirmation: "RETRY" },
      );
      assert.equal(notFailed.status, 409);
      assert.deepEqual(notFailed.json, {
        success: false,
        message: "Only failed webhook deliveries can be retried.",
      });
      assert.equal(notFailed.headers.get("cache-control"), "no-store");

      const unsupportedEvent = await WebhookEvent.create({
        provider: "paystack",
        eventType: "invoice.payment_failed",
        reference: invoiceReference,
        tenantId: invoiceTenant._id,
        outcome: "error",
      });
      const unsupported = await post(
        superAdmin,
        `/v1/admin/webhook-events/${unsupportedEvent._id.toString()}/retry`,
        { reason: "Retry", confirmation: "RETRY" },
      );
      assert.equal(unsupported.status, 409);
      assert.deepEqual(unsupported.json, {
        success: false,
        message:
          "This event cannot be replayed from local records. Use the provider dashboard if a replay is needed.",
      });

      const noReferenceEvent = await WebhookEvent.create({
        provider: "paystack",
        eventType: "charge.success",
        tenantId: invoiceTenant._id,
        outcome: "error",
      });
      const noReference = await post(
        superAdmin,
        `/v1/admin/webhook-events/${noReferenceEvent._id.toString()}/retry`,
        { reason: "Retry", confirmation: "RETRY" },
      );
      assert.equal(noReference.status, 409);
      assert.deepEqual(noReference.json, {
        success: false,
        message: "This delivery has no payment reference to reconcile.",
      });

      const orphanEvent = await WebhookEvent.create({
        provider: "paystack",
        eventType: "charge.success",
        reference: `ORPHAN-${new Types.ObjectId().toString()}`,
        tenantId: invoiceTenant._id,
        outcome: "error",
      });
      const orphan = await post(
        superAdmin,
        `/v1/admin/webhook-events/${orphanEvent._id.toString()}/retry`,
        { reason: "Retry", confirmation: "RETRY" },
      );
      assertMutationResponse(orphan, {
        message: "No pending local payment needed replay.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "webhook_event_retried",
          targetId: orphanEvent._id.toString(),
        }),
        0,
      );

      // A delivery whose tenant disagrees with the local payment is refused.
      const mismatchOwner = await fixtures.makeUser();
      const mismatchTenant = await fixtures.makeTenant({
        owner: mismatchOwner._id,
        name: "Mismatched Tenant Shop",
      });
      const mismatchInvoice = await fixtures.makeInvoice({
        tenantId: mismatchTenant._id,
        storeId: new Types.ObjectId(),
        createdBy: mismatchOwner._id,
        totalKobo: 50_000,
        status: "sent",
      });
      const mismatchReference = `MISMATCH-${new Types.ObjectId().toString()}`;
      await paymentModel.create({
        tenantId: mismatchTenant._id,
        invoiceId: mismatchInvoice._id,
        provider: "paystack",
        reference: mismatchReference,
        amountKobo: 50_000,
        status: "pending",
      });
      const mismatchEvent = await WebhookEvent.create({
        provider: "paystack",
        eventType: "charge.success",
        reference: mismatchReference,
        tenantId: invoiceTenant._id,
        outcome: "error",
      });
      const mismatch = await post(
        superAdmin,
        `/v1/admin/webhook-events/${mismatchEvent._id.toString()}/retry`,
        { reason: "Retry", confirmation: "RETRY" },
      );
      assert.equal(mismatch.status, 409);
      assert.deepEqual(mismatch.json, {
        success: false,
        message:
          "The local payment does not match this delivery's business.",
      });
      assert.equal(
        (await paymentModel.findOne({ reference: mismatchReference }).lean())
          ?.status,
        "pending",
      );
      assert.equal(
        await AuditLog.countDocuments({
          action: "webhook_event_retried",
          targetId: mismatchEvent._id.toString(),
        }),
        0,
      );

      // A processed subscription payment with the same reference must not hide
      // a still-pending invoice payment for that reference.
      const fallbackOwner = await fixtures.makeUser();
      const fallbackTenant = await fixtures.makeTenant({
        owner: fallbackOwner._id,
        name: "Fallback Invoice Shop",
      });
      const fallbackInvoice = await fixtures.makeInvoice({
        tenantId: fallbackTenant._id,
        storeId: new Types.ObjectId(),
        createdBy: fallbackOwner._id,
        totalKobo: 70_000,
        status: "sent",
      });
      const fallbackReference = `FALLBACK-${new Types.ObjectId().toString()}`;
      await subscriptionPaymentModel.create({
        tenant: mismatchTenant._id,
        planId: "monthly",
        provider: "paystack",
        reference: fallbackReference,
        amount: BILLING_PLANS.monthly.amount,
        currency: "NGN",
        status: "succeeded",
        paidAt: new Date(),
        periodEnd: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000),
      });
      await paymentModel.create({
        tenantId: fallbackTenant._id,
        invoiceId: fallbackInvoice._id,
        provider: "paystack",
        reference: fallbackReference,
        amountKobo: 70_000,
        status: "pending",
      });
      const fallbackEvent = await WebhookEvent.create({
        provider: "paystack",
        eventType: "charge.success",
        reference: fallbackReference,
        tenantId: fallbackTenant._id,
        outcome: "error",
      });
      const fallbackReplay = await post(
        superAdmin,
        `/v1/admin/webhook-events/${fallbackEvent._id.toString()}/retry`,
        { reason: "Pending invoice", confirmation: "RETRY" },
      );
      assertMutationResponse(fallbackReplay, {
        message: "Webhook delivery replayed locally.",
        changed: true,
      });
      assert.equal(
        (await invoiceModel.findById(fallbackInvoice._id).lean())?.status,
        "paid",
      );
      assert.equal(
        (await paymentModel.findOne({ reference: fallbackReference }).lean())
          ?.status,
        "succeeded",
      );

      // --- 6. Email retry: dead failure requeued -------------------------
      const emailOwner = await fixtures.makeUser();
      const emailTenant = await fixtures.makeTenant({
        owner: emailOwner._id,
        name: "Email Retry Shop",
      });
      const secretRecipient = `receipt-${new Types.ObjectId().toString()}@example.com`;
      const secretSubject = `Secret subject ${new Types.ObjectId().toString()}`;
      const secretHtml = `<p>Secret body ${new Types.ObjectId().toString()}</p>`;
      const secretError = `brevo failure ${new Types.ObjectId().toString()}`;
      const now = new Date();
      const deadEmail = await EmailQueue.create({
        tenantId: emailTenant._id,
        to: secretRecipient,
        subject: secretSubject,
        html: secretHtml,
        status: "failed",
        retryCount: 5,
        maxRetries: 5,
        lastError: secretError,
        lastErrorStack: `stack ${secretError}`,
        nextRetryAt: new Date(Date.now() + 60 * 60 * 1000),
        failedAt: now,
      });

      const requeued = await post(
        superAdmin,
        `/v1/admin/email-queue/${deadEmail._id.toString()}/retry`,
        { reason: "  Provider outage over  ", confirmation: "RETRY" },
        {
          "user-agent": "admin-support-test",
          "x-forwarded-for": "198.51.100.61",
        },
      );
      assertMutationResponse(requeued, {
        message: "Email requeued for delivery.",
        changed: true,
      });
      for (const secret of [
        "Provider outage over",
        secretRecipient,
        secretSubject,
        secretHtml,
        secretError,
      ]) {
        assert.equal(
          requeued.text.includes(secret),
          false,
          `email retry response must not include ${secret}`,
        );
      }

      const requeuedRow = await EmailQueue.findById(deadEmail._id).lean();
      assert.equal(requeuedRow?.status, "queued");
      assert.equal(requeuedRow?.retryCount, 0);
      assert.equal(requeuedRow?.lastError, undefined);
      assert.equal(requeuedRow?.lastErrorStack, undefined);
      assert.equal(requeuedRow?.nextRetryAt, undefined);
      assert.equal(requeuedRow?.failedAt, undefined);
      assert.equal(requeuedRow?.to, secretRecipient);
      assert.equal(requeuedRow?.subject, secretSubject);
      assert.equal(requeuedRow?.html, secretHtml);

      const emailAudits = await AuditLog.find({
        action: "email_queue_retried",
        targetId: deadEmail._id.toString(),
      }).lean();
      assert.equal(emailAudits.length, 1);
      const emailAudit = emailAudits[0];
      assert.equal(emailAudit.actorId?.toString(), superAdmin.userId);
      assert.equal(emailAudit.actorRole, "super_admin");
      assert.equal(
        emailAudit.tenantId?.toString(),
        emailTenant._id.toString(),
      );
      assert.equal(emailAudit.targetType, "email_queue");
      assert.deepEqual(emailAudit.metadata, {
        reason: "Provider outage over",
        mode: "requeued",
        retryCount: 5,
        maxRetries: 5,
      });
      assert.equal(emailAudit.ip, "198.51.100.61");
      assert.equal(emailAudit.userAgent, "admin-support-test");
      // Audit metadata must never contain email content or error text.
      const auditJson = JSON.stringify(emailAudit);
      for (const secret of [
        secretRecipient,
        secretSubject,
        secretHtml,
        secretError,
      ]) {
        assert.equal(
          auditJson.includes(secret),
          false,
          `email retry audit must not include ${secret}`,
        );
      }

      const requeuedRepeat = await post(
        superAdmin,
        `/v1/admin/email-queue/${deadEmail._id.toString()}/retry`,
        { reason: "Again", confirmation: "RETRY" },
      );
      assertMutationResponse(requeuedRepeat, {
        message: "This email is already queued.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "email_queue_retried",
          targetId: deadEmail._id.toString(),
        }),
        1,
      );

      // --- 7. Email retry: retrying failure made due now -----------------
      const futureRetryEmail = await EmailQueue.create({
        tenantId: emailTenant._id,
        to: "retrying@example.com",
        subject: "Retrying",
        html: "<p>Retrying</p>",
        status: "failed",
        retryCount: 2,
        maxRetries: 5,
        lastError: "soft failure",
        nextRetryAt: new Date(Date.now() + 30 * 60 * 1000),
        failedAt: now,
      });
      const retryNow = await post(
        superAdmin,
        `/v1/admin/email-queue/${futureRetryEmail._id.toString()}/retry`,
        { reason: "Send sooner", confirmation: "RETRY" },
      );
      assertMutationResponse(retryNow, {
        message: "Email marked due for the next retry run.",
        changed: true,
      });
      const dueRow = await EmailQueue.findById(futureRetryEmail._id).lean();
      assert.equal(dueRow?.status, "failed");
      assert.equal(dueRow?.retryCount, 2);
      assert.ok(
        dueRow?.nextRetryAt instanceof Date &&
          dueRow.nextRetryAt.getTime() <= Date.now(),
      );
      const retryNowAudit = await AuditLog.findOne({
        action: "email_queue_retried",
        targetId: futureRetryEmail._id.toString(),
      }).lean();
      assert.deepEqual(retryNowAudit?.metadata, {
        reason: "Send sooner",
        mode: "retry_now",
        retryCount: 2,
        maxRetries: 5,
      });
      const retryNowRepeat = await post(
        superAdmin,
        `/v1/admin/email-queue/${futureRetryEmail._id.toString()}/retry`,
        { reason: "Again", confirmation: "RETRY" },
      );
      assertMutationResponse(retryNowRepeat, {
        message: "This email is already due for retry.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "email_queue_retried",
          targetId: futureRetryEmail._id.toString(),
        }),
        1,
      );

      // Already-due failed row is a no-op.
      const alreadyDueEmail = await EmailQueue.create({
        tenantId: emailTenant._id,
        to: "due@example.com",
        subject: "Due",
        html: "<p>Due</p>",
        status: "failed",
        retryCount: 1,
        maxRetries: 5,
        nextRetryAt: new Date(Date.now() - 60_000),
      });
      const alreadyDue = await post(
        superAdmin,
        `/v1/admin/email-queue/${alreadyDueEmail._id.toString()}/retry`,
        { reason: "Again", confirmation: "RETRY" },
      );
      assertMutationResponse(alreadyDue, {
        message: "This email is already due for retry.",
        changed: false,
      });

      // A dead row with maxRetries 0 is requeued with at least one attempt so
      // the cron's `retryCount < maxRetries` due filter picks it up.
      const zeroMaxEmail = await EmailQueue.create({
        tenantId: emailTenant._id,
        to: "zero@example.com",
        subject: "Zero budget",
        html: "<p>Zero budget</p>",
        status: "failed",
        retryCount: 0,
        maxRetries: 0,
        lastError: "dead on arrival",
      });
      const zeroMax = await post(
        superAdmin,
        `/v1/admin/email-queue/${zeroMaxEmail._id.toString()}/retry`,
        { reason: "Zero budget requeue", confirmation: "RETRY" },
      );
      assertMutationResponse(zeroMax, {
        message: "Email requeued for delivery.",
        changed: true,
      });
      const zeroMaxRow = await EmailQueue.findById(zeroMaxEmail._id).lean();
      assert.equal(zeroMaxRow?.status, "queued");
      assert.equal(zeroMaxRow?.retryCount, 0);
      assert.equal(zeroMaxRow?.maxRetries, 1);
      assert.deepEqual(
        (
          await AuditLog.findOne({
            action: "email_queue_retried",
            targetId: zeroMaxEmail._id.toString(),
          }).lean()
        )?.metadata,
        {
          reason: "Zero budget requeue",
          mode: "requeued",
          retryCount: 0,
          maxRetries: 1,
        },
      );

      // Sending and sent rows are refused.
      const sendingEmail = await EmailQueue.create({
        tenantId: emailTenant._id,
        to: "sending@example.com",
        subject: "Sending",
        html: "<p>Sending</p>",
        status: "sending",
        retryCount: 1,
        maxRetries: 5,
      });
      const sendingResponse = await post(
        superAdmin,
        `/v1/admin/email-queue/${sendingEmail._id.toString()}/retry`,
        { reason: "Retry", confirmation: "RETRY" },
      );
      assert.equal(sendingResponse.status, 409);
      assert.deepEqual(sendingResponse.json, {
        success: false,
        message:
          "This email is currently being sent. Wait for the delivery attempt to finish.",
      });
      assert.equal(
        (await EmailQueue.findById(sendingEmail._id).lean())?.status,
        "sending",
      );

      const sentEmail = await EmailQueue.create({
        tenantId: emailTenant._id,
        to: "sent@example.com",
        subject: "Sent",
        html: "<p>Sent</p>",
        status: "sent",
        retryCount: 1,
        maxRetries: 5,
        sentAt: now,
      });
      const sentResponse = await post(
        superAdmin,
        `/v1/admin/email-queue/${sentEmail._id.toString()}/retry`,
        { reason: "Retry", confirmation: "RETRY" },
      );
      assert.equal(sentResponse.status, 409);
      assert.deepEqual(sentResponse.json, {
        success: false,
        message: "This email was already sent.",
      });

      // --- 8. Subscription reconcile -------------------------------------
      const makeTenantWithSubscription = async (
        name: string,
        subscription: Record<string, unknown>,
      ) => {
        const owner = await fixtures.makeUser();
        const tenant = await fixtures.makeTenant({ owner: owner._id, name });
        await subscriptionModel.create({
          tenant: tenant._id,
          provider: "paystack",
          planId: "monthly",
          providerSubscriptionCode: `SUB-${new Types.ObjectId().toString()}`,
          ...subscription,
        });
        return tenant;
      };

      // Active with expired period -> expired.
      const expiredActor = await makeTenantWithSubscription(
        "Reconcile Expired Active Shop",
        {
          status: "active",
          currentPeriodEnd: new Date(Date.now() - 60_000),
        },
      );
      const reconcile = await post(
        superAdmin,
        `/v1/admin/businesses/${expiredActor._id.toString()}/subscription/reconcile`,
        { reason: "  End of period passed  ", confirmation: "RECONCILE" },
        {
          "user-agent": "admin-support-test",
          "x-forwarded-for": "198.51.100.62",
        },
      );
      assertMutationResponse(reconcile, {
        message: "Subscription status updated from active to expired.",
        changed: true,
      });
      assert.equal(
        (await subscriptionModel.findOne({ tenant: expiredActor._id }).lean())
          ?.status,
        "expired",
      );
      const reconcileAudits = await AuditLog.find({
        action: "subscription_repaired",
        targetId: expiredActor._id.toString(),
      }).lean();
      assert.equal(reconcileAudits.length, 1);
      const reconcileAudit = reconcileAudits[0];
      assert.equal(reconcileAudit.actorId?.toString(), superAdmin.userId);
      assert.equal(reconcileAudit.actorRole, "super_admin");
      assert.equal(
        reconcileAudit.tenantId?.toString(),
        expiredActor._id.toString(),
      );
      assert.equal(reconcileAudit.targetType, "tenant");
      assert.deepEqual(reconcileAudit.metadata, {
        reason: "End of period passed",
        operation: "reconcile",
        fromStatus: "active",
        toStatus: "expired",
        trialEndsAtRepaired: false,
      });
      assert.equal(reconcileAudit.ip, "198.51.100.62");
      assert.equal(reconcileAudit.userAgent, "admin-support-test");

      const reconcileRepeat = await post(
        superAdmin,
        `/v1/admin/businesses/${expiredActor._id.toString()}/subscription/reconcile`,
        { reason: "Again", confirmation: "RECONCILE" },
      );
      assertMutationResponse(reconcileRepeat, {
        message: "Subscription status already matches its local dates.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "subscription_repaired",
          targetId: expiredActor._id.toString(),
        }),
        1,
      );

      // Trialing without trialEndsAt -> derives end and stays trialing.
      const trialStartedAt = new Date();
      const backfillTenant = await makeTenantWithSubscription(
        "Reconcile Trial Backfill Shop",
        {
          status: "trialing",
          trialStartedAt,
          trialEndsAt: undefined,
        },
      );
      const backfill = await post(
        superAdmin,
        `/v1/admin/businesses/${backfillTenant._id.toString()}/subscription/reconcile`,
        { reason: "Missing trial end", confirmation: "RECONCILE" },
      );
      assertMutationResponse(backfill, {
        message: "Trial end date repaired.",
        changed: true,
      });
      const backfilledSub = await subscriptionModel
        .findOne({ tenant: backfillTenant._id })
        .lean();
      assert.equal(backfilledSub?.status, "trialing");
      assert.equal(
        backfilledSub?.trialEndsAt?.getTime(),
        getTrialEndsAt(trialStartedAt).getTime(),
      );
      const backfillAudit = await AuditLog.findOne({
        action: "subscription_repaired",
        targetId: backfillTenant._id.toString(),
      }).lean();
      assert.deepEqual(backfillAudit?.metadata, {
        reason: "Missing trial end",
        operation: "reconcile",
        fromStatus: "trialing",
        toStatus: "trialing",
        trialEndsAtRepaired: true,
      });
      const backfillRepeat = await post(
        superAdmin,
        `/v1/admin/businesses/${backfillTenant._id.toString()}/subscription/reconcile`,
        { reason: "Again", confirmation: "RECONCILE" },
      );
      assertMutationResponse(backfillRepeat, {
        message: "Subscription status already matches its local dates.",
        changed: false,
      });

      // Trialing with expired trial -> expired.
      const expiredTrialTenant = await makeTenantWithSubscription(
        "Reconcile Expired Trial Shop",
        {
          status: "trialing",
          trialStartedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
          trialEndsAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
        },
      );
      const expiredTrial = await post(
        superAdmin,
        `/v1/admin/businesses/${expiredTrialTenant._id.toString()}/subscription/reconcile`,
        { reason: "Trial ended", confirmation: "RECONCILE" },
      );
      assertMutationResponse(expiredTrial, {
        message: "Subscription status updated from trialing to expired.",
        changed: true,
      });

      // Expired with future paid period -> active / non_renewing.
      const futurePeriodEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
      const expiredPaidTenant = await makeTenantWithSubscription(
        "Reconcile Expired Paid Shop",
        {
          status: "expired",
          willRenew: true,
          currentPeriodEnd: futurePeriodEnd,
        },
      );
      const reactivated = await post(
        superAdmin,
        `/v1/admin/businesses/${expiredPaidTenant._id.toString()}/subscription/reconcile`,
        { reason: "Paid period current", confirmation: "RECONCILE" },
      );
      assertMutationResponse(reactivated, {
        message: "Subscription status updated from expired to active.",
        changed: true,
      });

      const nonRenewingTenant = await makeTenantWithSubscription(
        "Reconcile Expired Non Renewing Shop",
        {
          status: "expired",
          willRenew: false,
          currentPeriodEnd: futurePeriodEnd,
        },
      );
      const nonRenewing = await post(
        superAdmin,
        `/v1/admin/businesses/${nonRenewingTenant._id.toString()}/subscription/reconcile`,
        { reason: "Paid period current", confirmation: "RECONCILE" },
      );
      assertMutationResponse(nonRenewing, {
        message:
          "Subscription status updated from expired to non_renewing.",
        changed: true,
      });

      // Expired with current trial dates -> trialing.
      const trialRecoverTenant = await makeTenantWithSubscription(
        "Reconcile Trial Recovery Shop",
        {
          status: "expired",
          trialEndsAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
        },
      );
      const trialRecovered = await post(
        superAdmin,
        `/v1/admin/businesses/${trialRecoverTenant._id.toString()}/subscription/reconcile`,
        { reason: "Trial still current", confirmation: "RECONCILE" },
      );
      assertMutationResponse(trialRecovered, {
        message: "Subscription status updated from expired to trialing.",
        changed: true,
      });

      // Already matching active / pending are no-ops.
      const matchingActiveTenant = await makeTenantWithSubscription(
        "Reconcile Matching Active Shop",
        {
          status: "active",
          currentPeriodEnd: futurePeriodEnd,
        },
      );
      const matchingActive = await post(
        superAdmin,
        `/v1/admin/businesses/${matchingActiveTenant._id.toString()}/subscription/reconcile`,
        { reason: "Already fine", confirmation: "RECONCILE" },
      );
      assertMutationResponse(matchingActive, {
        message: "Subscription status already matches its local dates.",
        changed: false,
      });

      const pendingTenant = await makeTenantWithSubscription(
        "Reconcile Pending Shop",
        { status: "pending" },
      );
      const pendingReconcile = await post(
        superAdmin,
        `/v1/admin/businesses/${pendingTenant._id.toString()}/subscription/reconcile`,
        { reason: "Checkout in progress", confirmation: "RECONCILE" },
      );
      assertMutationResponse(pendingReconcile, {
        message: "Subscription status already matches its local dates.",
        changed: false,
      });

      // Missing subscription -> 404.
      const noSubscriptionOwner = await fixtures.makeUser();
      const noSubscriptionTenant = await fixtures.makeTenant({
        owner: noSubscriptionOwner._id,
        name: "No Subscription Shop",
      });
      for (const route of [SUPPORT_ROUTES[2], SUPPORT_ROUTES[3]]) {
        const missingSubscription = await post(
          superAdmin,
          route.path(noSubscriptionTenant._id.toString()),
          route.validBody,
        );
        assert.equal(missingSubscription.status, 404, route.name);
        assert.deepEqual(missingSubscription.json, {
          success: false,
          message: "Subscription not found.",
        });
      }

      // --- 9. Subscription apply payment ---------------------------------
      // Re-applying mirrors webhook activation: only a `non_renewing`
      // subscription stays non-renewing; a cancelled expired row with a
      // covering payment returns to active and renewing and clears the
      // cancellation date.
      const applyTenant = await makeTenantWithSubscription(
        "Apply Payment Shop",
        {
          status: "expired",
          planId: "monthly",
          willRenew: false,
          cancelledAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      );
      const applyReference = `APPLY-${new Types.ObjectId().toString()}`;
      const applyPeriodEnd = new Date(Date.now() + 25 * 24 * 60 * 60 * 1000);
      await subscriptionPaymentModel.create({
        tenant: applyTenant._id,
        planId: "annual",
        provider: "paystack",
        reference: applyReference,
        amount: BILLING_PLANS.annual.amount,
        currency: "NGN",
        status: "succeeded",
        paidAt: new Date(),
        periodEnd: applyPeriodEnd,
      });

      const applied = await post(
        superAdmin,
        `/v1/admin/businesses/${applyTenant._id.toString()}/subscription/apply-payment`,
        { reason: "  Paid but expired  ", confirmation: "APPLY" },
        {
          "user-agent": "admin-support-test",
          "x-forwarded-for": "198.51.100.63",
        },
      );
      assertMutationResponse(applied, {
        message:
          "Subscription updated to active from its latest succeeded payment.",
        changed: true,
      });
      const appliedSub = await subscriptionModel
        .findOne({ tenant: applyTenant._id })
        .lean();
      assert.equal(appliedSub?.status, "active");
      assert.equal(appliedSub?.planId, "annual");
      assert.equal(appliedSub?.willRenew, true);
      assert.equal(appliedSub?.lastPaymentReference, applyReference);
      assert.equal(
        appliedSub?.currentPeriodEnd?.getTime(),
        applyPeriodEnd.getTime(),
      );
      assert.equal(appliedSub?.cancelledAt, undefined);
      const applyAudits = await AuditLog.find({
        action: "subscription_repaired",
        targetId: applyTenant._id.toString(),
      }).lean();
      assert.equal(applyAudits.length, 1);
      const applyAudit = applyAudits[0];
      assert.equal(applyAudit.actorId?.toString(), superAdmin.userId);
      assert.equal(applyAudit.actorRole, "super_admin");
      assert.equal(
        applyAudit.tenantId?.toString(),
        applyTenant._id.toString(),
      );
      assert.equal(applyAudit.targetType, "tenant");
      assert.deepEqual(applyAudit.metadata, {
        reason: "Paid but expired",
        operation: "apply_payment",
        fromStatus: "expired",
        toStatus: "active",
        paymentReference: applyReference,
      });
      assert.equal(applyAudit.ip, "198.51.100.63");
      assert.equal(applyAudit.userAgent, "admin-support-test");

      const appliedRepeat = await post(
        superAdmin,
        `/v1/admin/businesses/${applyTenant._id.toString()}/subscription/apply-payment`,
        { reason: "Again", confirmation: "APPLY" },
      );
      assertMutationResponse(appliedRepeat, {
        message:
          "Subscription already reflects its latest succeeded payment.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "subscription_repaired",
          targetId: applyTenant._id.toString(),
        }),
        1,
      );

      // Non-renewing stays non-renewing and keeps its cancellation date.
      const cancelledAt = new Date(Date.now() - 12 * 60 * 60 * 1000);
      const nonRenewApplyTenant = await makeTenantWithSubscription(
        "Apply Payment Non Renewing Shop",
        {
          status: "non_renewing",
          planId: "monthly",
          willRenew: false,
          cancelledAt,
        },
      );
      const nonRenewReference = `APPLY-NR-${new Types.ObjectId().toString()}`;
      await subscriptionPaymentModel.create({
        tenant: nonRenewApplyTenant._id,
        planId: "six-months",
        provider: "paystack",
        reference: nonRenewReference,
        amount: BILLING_PLANS["six-months"].amount,
        currency: "NGN",
        status: "succeeded",
        paidAt: new Date(),
        periodEnd: applyPeriodEnd,
      });
      const nonRenewApplied = await post(
        superAdmin,
        `/v1/admin/businesses/${nonRenewApplyTenant._id.toString()}/subscription/apply-payment`,
        { reason: "Paid but non-renewing", confirmation: "APPLY" },
      );
      assertMutationResponse(nonRenewApplied, {
        message:
          "Subscription updated to non_renewing from its latest succeeded payment.",
        changed: true,
      });
      const nonRenewSub = await subscriptionModel
        .findOne({ tenant: nonRenewApplyTenant._id })
        .lean();
      assert.equal(nonRenewSub?.status, "non_renewing");
      assert.equal(nonRenewSub?.willRenew, false);
      assert.equal(nonRenewSub?.planId, "six-months");
      assert.equal(
        nonRenewSub?.currentPeriodEnd?.getTime(),
        applyPeriodEnd.getTime(),
      );
      assert.equal(nonRenewSub?.cancelledAt?.getTime(), cancelledAt.getTime());

      // An existing later period end is preserved (`$max` semantics).
      const laterPeriodEnd = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
      const laterTenant = await makeTenantWithSubscription(
        "Apply Payment Later Period Shop",
        {
          status: "expired",
          planId: "monthly",
          willRenew: true,
          currentPeriodEnd: laterPeriodEnd,
        },
      );
      const laterReference = `APPLY-LATER-${new Types.ObjectId().toString()}`;
      await subscriptionPaymentModel.create({
        tenant: laterTenant._id,
        planId: "annual",
        provider: "paystack",
        reference: laterReference,
        amount: BILLING_PLANS.annual.amount,
        currency: "NGN",
        status: "succeeded",
        paidAt: new Date(),
        periodEnd: applyPeriodEnd,
      });
      const laterApplied = await post(
        superAdmin,
        `/v1/admin/businesses/${laterTenant._id.toString()}/subscription/apply-payment`,
        { reason: "Restore active state", confirmation: "APPLY" },
      );
      assertMutationResponse(laterApplied, {
        message:
          "Subscription updated to active from its latest succeeded payment.",
        changed: true,
      });
      const laterSub = await subscriptionModel
        .findOne({ tenant: laterTenant._id })
        .lean();
      assert.equal(
        laterSub?.currentPeriodEnd?.getTime(),
        laterPeriodEnd.getTime(),
      );
      assert.equal(laterSub?.planId, "annual");
      assert.equal(laterSub?.lastPaymentReference, laterReference);

      // No succeeded payment covering now -> no-op, no audit.
      const unpaidTenant = await makeTenantWithSubscription(
        "Apply Payment Unpaid Shop",
        { status: "expired", planId: "monthly" },
      );
      await subscriptionPaymentModel.create({
        tenant: unpaidTenant._id,
        planId: "monthly",
        provider: "paystack",
        reference: `APPLY-OLD-${new Types.ObjectId().toString()}`,
        amount: BILLING_PLANS.monthly.amount,
        currency: "NGN",
        status: "succeeded",
        paidAt: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000),
        periodEnd: new Date(Date.now() - 24 * 60 * 60 * 1000),
      });
      await subscriptionPaymentModel.create({
        tenant: unpaidTenant._id,
        planId: "monthly",
        provider: "paystack",
        reference: `APPLY-PENDING-${new Types.ObjectId().toString()}`,
        amount: BILLING_PLANS.monthly.amount,
        currency: "NGN",
        status: "pending",
        periodEnd: applyPeriodEnd,
      });
      const noCoveringPayment = await post(
        superAdmin,
        `/v1/admin/businesses/${unpaidTenant._id.toString()}/subscription/apply-payment`,
        { reason: "No local payment", confirmation: "APPLY" },
      );
      assertMutationResponse(noCoveringPayment, {
        message: "No succeeded local payment covers the current period.",
        changed: false,
      });
      assert.equal(
        await AuditLog.countDocuments({
          action: "subscription_repaired",
          targetId: unpaidTenant._id.toString(),
        }),
        0,
      );
      assert.equal(
        (await subscriptionModel.findOne({ tenant: unpaidTenant._id }).lean())
          ?.status,
        "expired",
      );
    });
  } finally {
    await db.close();
  }
});
