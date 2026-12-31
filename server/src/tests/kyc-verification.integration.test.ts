import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { test } from "node:test";
import { connectTestDb } from "./test-db.js";

const PAUSED_PAYMENT_MESSAGE =
  "Online payments are paused for this business. Pay by bank transfer using the details on the bill.";

const VALID_SUBMISSION = {
  idType: "BVN" as const,
  idNumber: "12345678901",
  fullName: "Chika Nwosu",
  dateOfBirth: "2004-05-11",
};

test("unverified online collections count once, warn at 80%, and cap checkout", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { processInvoicePaymentEvent, getPublicInvoiceService, initializeInvoicePaymentService },
      { paystackProvider },
      { default: tenantModel },
      { default: invoiceModel },
      { default: paymentModel },
      { default: auditLogModel },
      { default: notificationModel },
      { EmailService },
      { createInvoiceToken, invoiceTokenHash },
      fixtures,
    ] = await Promise.all([
      import("../services/invoice-payment.service.js"),
      import("../services/paystack.provider.js"),
      import("../models/tenant.model.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/notification.model.js"),
      import("../services/email.service.js"),
      import("../libs/invoice-token.js"),
      import("./fixtures.js"),
    ]);

    const originalInitialize = paystackProvider.initializeInvoicePayment;
    paystackProvider.initializeInvoicePayment = async (input) => ({
      authorizationUrl: `https://checkout.test/${input.reference}`,
      reference: input.reference,
    });
    const warningEmails: Array<Record<string, unknown>> = [];
    const originalWarningEmail = EmailService.sendVerificationWarningEmail;
    EmailService.sendVerificationWarningEmail = async (input) => {
      warningEmails.push(input);
      return { success: true, queued: true };
    };

    try {
      const owner = await fixtures.makeUser();
      const tenant = await fixtures.makeTenant({ owner: owner._id, name: "Cap Shop" });
      await tenantModel.updateOne(
        { _id: tenant._id },
        {
          $set: {
            paystackSubaccountCode: "ACCT_cap_test",
            payoutAccount: {
              bankName: "Test Bank",
              accountNumber: "0123456789",
              accountName: "Cap Shop",
            },
          },
        },
      );
      // Simulate a legacy business created before KYC fields existed: the
      // schema default does not backfill existing MongoDB documents.
      await tenantModel.updateOne(
        { _id: tenant._id },
        {
          $unset: {
            verificationTier: "",
            onlineCollectionsKobo: "",
            onlineCollectionsWarningSentAt: "",
          },
        },
      );

      const storeId = new Types.ObjectId();

      const makePayableInvoice = async (amountKobo: number) => {
        const invoice = await fixtures.makeInvoice({
          tenantId: tenant._id,
          storeId,
          createdBy: owner._id,
          totalKobo: amountKobo,
          status: "sent",
        });
        const token = createInvoiceToken(invoice._id.toString(), 0);
        await invoiceModel.updateOne(
          { _id: invoice._id },
          { $set: { tokenHash: invoiceTokenHash(token), tokenVersion: 0 } },
        );
        return { invoice, token };
      };

      const applyPendingPayment = async (amountKobo: number) => {
        const invoice = await fixtures.makeInvoice({
          tenantId: tenant._id,
          storeId,
          createdBy: owner._id,
          totalKobo: amountKobo,
          status: "sent",
        });
        const reference = `INVPAY-${invoice._id.toString()}-${randomUUID().slice(0, 6)}`;
        await paymentModel.create({
          tenantId: tenant._id,
          invoiceId: invoice._id,
          provider: "paystack",
          reference,
          amountKobo,
          status: "pending",
        });
        return processInvoicePaymentEvent({
          type: "payment.succeeded",
          reference,
          amount: amountKobo,
          currency: "NGN",
          paidAt: new Date(),
        });
      };

      // Fresh unverified business below the cap stays open online.
      const initial = await makePayableInvoice(100_000);
      const initialPublic = await getPublicInvoiceService(initial.token);
      assert.ok(initialPublic);
      assert.equal(initialPublic.onlinePaymentEnabled, true);

      // An applied payment counts once, crossing ₦20m sends one warning.
      await tenantModel.updateOne(
        { _id: tenant._id },
        { $set: { onlineCollectionsKobo: 2_000_000_000 - 100_000 } },
      );
      const warningResult = await applyPendingPayment(100_000);
      assert.equal(warningResult.outcome, "applied");
      const warnedTenant = await tenantModel.findById(tenant._id).lean();
      assert.equal(warnedTenant?.onlineCollectionsKobo, 2_000_000_000);
      assert.ok(warnedTenant?.onlineCollectionsWarningSentAt instanceof Date);
      assert.equal(
        await notificationModel.countDocuments({
          tenantId: tenant._id,
          type: "verification_warning",
          audience: "owner",
        }),
        1,
      );
      assert.equal(
        await auditLogModel.countDocuments({
          tenantId: tenant._id,
          action: "verification_warning_sent",
        }),
        1,
      );
      assert.equal(warningEmails.length, 1);
      assert.equal(warningEmails[0]?.tenantId, tenant._id.toString());
      assert.equal(warningEmails[0]?.to, owner.email);
      assert.equal(warningEmails[0]?.collectedKobo, 2_000_000_000);
      assert.equal(warningEmails[0]?.thresholdKobo, 2_500_000_000);
      assert.equal(warningEmails[0]?.capped, false);

      // Another collection above 80% never repeats the warning.
      const secondResult = await applyPendingPayment(100_000);
      assert.equal(secondResult.outcome, "applied");
      assert.equal(
        (await tenantModel.findById(tenant._id).lean())?.onlineCollectionsKobo,
        2_000_100_000,
      );
      assert.equal(
        await notificationModel.countDocuments({
          tenantId: tenant._id,
          type: "verification_warning",
        }),
        1,
      );
      assert.equal(
        await auditLogModel.countDocuments({
          tenantId: tenant._id,
          action: "verification_warning_sent",
        }),
        1,
      );

      // A checkout that would push lifetime collections past ₦25m is blocked
      // before any pending payment row is created, and the page falls back to
      // bank transfer.
      const crossing = await makePayableInvoice(500_000_000);
      const crossingPublic = await getPublicInvoiceService(crossing.token);
      assert.ok(crossingPublic);
      assert.equal(crossingPublic.onlinePaymentEnabled, false);
      assert.equal(crossingPublic.business.bankAccount?.accountNumber, "0123456789");
      const crossingBlocked = await initializeInvoicePaymentService(
        crossing.token,
        "http://localhost:3900",
      );
      assert.deepEqual(crossingBlocked, {
        success: false,
        status: 403,
        message: PAUSED_PAYMENT_MESSAGE,
      });
      assert.equal(
        await paymentModel.countDocuments({ invoiceId: crossing.invoice._id }),
        0,
      );

      // Landing exactly on the cap is allowed once.
      await tenantModel.updateOne(
        { _id: tenant._id },
        { $set: { onlineCollectionsKobo: 2_000_000_000 } },
      );
      const exact = await makePayableInvoice(500_000_000);
      const exactPublic = await getPublicInvoiceService(exact.token);
      assert.equal(exactPublic?.onlinePaymentEnabled, true);
      const exactCheckout = await initializeInvoicePaymentService(
        exact.token,
        "http://localhost:3900",
      );
      assert.equal(exactCheckout.success, true);
      if (exactCheckout.success) {
        assert.equal(exactCheckout.amountKobo, 500_000_000);
      }
      assert.equal(
        await paymentModel.countDocuments({
          invoiceId: exact.invoice._id,
          status: "pending",
        }),
        1,
      );

      // At the cap any new checkout is refused, even a small one.
      await tenantModel.updateOne(
        { _id: tenant._id },
        { $set: { onlineCollectionsKobo: 2_500_000_000 } },
      );
      const atCap = await makePayableInvoice(100_000);
      assert.equal(
        (await getPublicInvoiceService(atCap.token))?.onlinePaymentEnabled,
        false,
      );
      assert.deepEqual(
        await initializeInvoicePaymentService(atCap.token, "http://localhost:3900"),
        { success: false, status: 403, message: PAUSED_PAYMENT_MESSAGE },
      );
      assert.equal(await paymentModel.countDocuments({ invoiceId: atCap.invoice._id }), 0);

      // Tier 1 lifts the v1 cap (Tier 2 is deferred).
      await tenantModel.updateOne(
        { _id: tenant._id },
        { $set: { verificationTier: 1 } },
      );
      const verified = await makePayableInvoice(100_000_000);
      assert.equal(
        (await getPublicInvoiceService(verified.token))?.onlinePaymentEnabled,
        true,
      );
      const verifiedCheckout = await initializeInvoicePaymentService(
        verified.token,
        "http://localhost:3900",
      );
      assert.equal(verifiedCheckout.success, true);
    } finally {
      paystackProvider.initializeInvoicePayment = originalInitialize;
      EmailService.sendVerificationWarningEmail = originalWarningEmail;
    }
  } finally {
    await db.close();
  }
});

test("Tier 1 verification submits safely, enforces attempts, and both staff roles review", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createTestActor, createTestStaffActor, moveActorToTenant, withServer },
      { premblyProvider },
      { getVerificationStatusService, submitVerificationService },
      {
        PROVIDER_UNAVAILABLE_MESSAGE,
        VERIFICATION_ALREADY_DONE_MESSAGE,
        VERIFICATION_ATTEMPT_LIMIT_MESSAGE,
        VERIFICATION_IN_PROGRESS_MESSAGE,
      },
      { default: tenantModel },
      { default: verificationSubmissionModel },
      { default: AuditLog },
      { default: notificationModel },
      { EmailService },
      fixtures,
    ] = await Promise.all([
      import("./http-harness.js"),
      import("../services/prembly.provider.js"),
      import("../services/verification.service.js"),
      import("../services/verification.service.js"),
      import("../models/tenant.model.js"),
      import("../models/verification-submission.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/notification.model.js"),
      import("../services/email.service.js"),
      import("./fixtures.js"),
    ]);

    const originalIsConfigured = premblyProvider.isConfigured;
    const originalVerify = premblyProvider.verify;
    const outcomeEmails: Array<Record<string, unknown>> = [];
    const originalOutcomeEmail = EmailService.sendVerificationOutcomeEmail;
    EmailService.sendVerificationOutcomeEmail = async (input) => {
      outcomeEmails.push(input);
      return { success: true, queued: true };
    };
    let verifyCalls = 0;
    let nextOutcome: Awaited<ReturnType<typeof premblyProvider.verify>> = {
      kind: "provider_error",
      code: "04",
      referenceId: null,
    };
    premblyProvider.verify = async (input) => {
      verifyCalls += 1;
      assert.equal("idNumber" in input, true);
      return nextOutcome;
    };

    try {
      await withServer(async () => {
        const owner = await createTestActor({
          name: "KYC Owner",
          tenantName: "KYC Shop",
        });
        const manager = await createTestActor({ name: "KYC Manager" });
        await moveActorToTenant(manager, owner.tenantId, "manager");
        const ownerTenantId = new Types.ObjectId(owner.tenantId);

        // Status defaults.
        const initial = await owner.request("/v1/tenant/verification");
        assert.equal(initial.status, 200, initial.text);
        assert.deepEqual(initial.json.body, {
          verificationTier: 0,
          onlineCollectionsKobo: 0,
          tier1ThresholdKobo: 2_500_000_000,
          warningThresholdKobo: 2_000_000_000,
          onlineCollectionsCapped: false,
          attemptsUsed: 0,
          attemptsRemaining: 3,
          submission: null,
        });
        assert.equal(initial.headers.get("cache-control"), "no-store");

        // Only the owner can view or submit verification.
        for (const response of [
          await manager.request("/v1/tenant/verification"),
          await manager.request("/v1/tenant/verification", {
            method: "POST",
            body: VALID_SUBMISSION,
          }),
        ]) {
          assert.ok([401, 403].includes(response.status), response.text);
          assert.equal(response.json?.body, undefined);
        }

        // Strict validation and no raw-ID echo.
        const badShape = await owner.request("/v1/tenant/verification", {
          method: "POST",
          body: { ...VALID_SUBMISSION, idNumber: "123", idType: "PASSPORT", extra: true },
        });
        assert.equal(badShape.status, 400, badShape.text);
        assert.equal(badShape.text.includes(VALID_SUBMISSION.idNumber), false);

        // Provider not configured is a 503, never a rejection or consumed try.
        premblyProvider.isConfigured = () => false;
        const unconfigured = await owner.request("/v1/tenant/verification", {
          method: "POST",
          body: VALID_SUBMISSION,
        });
        assert.equal(unconfigured.status, 503, unconfigured.text);
        assert.equal(unconfigured.json.message, PROVIDER_UNAVAILABLE_MESSAGE);
        assert.equal(unconfigured.text.includes(VALID_SUBMISSION.idNumber), false);
        assert.equal(
          await verificationSubmissionModel.countDocuments({ tenantId: ownerTenantId }),
          0,
        );
        const afterUnconfigured = await owner.request("/v1/tenant/verification");
        assert.equal(afterUnconfigured.json.body.attemptsRemaining, 3);

        // Provider account/config errors never consume a failed attempt.
        premblyProvider.isConfigured = () => true;
        verifyCalls = 0;
        nextOutcome = { kind: "provider_error", code: "04", referenceId: null };
        const providerError = await owner.request("/v1/tenant/verification", {
          method: "POST",
          body: VALID_SUBMISSION,
        });
        assert.equal(providerError.status, 503, providerError.text);
        assert.equal(providerError.text.includes(VALID_SUBMISSION.idNumber), false);
        assert.equal(verifyCalls, 1);
        assert.equal(
          await verificationSubmissionModel.countDocuments({ tenantId: ownerTenantId }),
          0,
        );
        assert.equal(
          (await owner.request("/v1/tenant/verification")).json.body.attemptsRemaining,
          3,
        );

        // A no-record result rejects the attempt, stores only the mask and
        // reference, and notifies + emails the owner.
        verifyCalls = 0;
        nextOutcome = { kind: "rejected", reason: "no_record", referenceId: "ref-no" };
        const rejected = await owner.request("/v1/tenant/verification", {
          method: "POST",
          body: VALID_SUBMISSION,
        });
        assert.equal(rejected.status, 200, rejected.text);
        assert.equal(rejected.json.message, "Verification could not be confirmed.");
        assert.equal(rejected.json.body.submission.status, "rejected");
        assert.equal(rejected.json.body.submission.failureReason, "no_record");
        assert.equal(rejected.json.body.submission.idLast4, "8901");
        assert.equal(rejected.json.body.attemptsUsed, 1);
        assert.equal(rejected.json.body.attemptsRemaining, 2);
        assert.equal(rejected.text.includes(VALID_SUBMISSION.idNumber), false);

        const rejectedRow = await verificationSubmissionModel
          .findOne({ tenantId: ownerTenantId })
          .sort({ createdAt: -1 })
          .lean();
        assert.ok(rejectedRow);
        assert.equal(rejectedRow.idLast4, "8901");
        assert.equal(rejectedRow.providerReference, "ref-no");
        assert.ok(rejectedRow.failedAt instanceof Date);
        assert.equal(rejectedRow.active, false);
        assert.equal(JSON.stringify(rejectedRow).includes(VALID_SUBMISSION.idNumber), false);
        assert.equal(
          await notificationModel.countDocuments({
            tenantId: ownerTenantId,
            type: "verification_rejected",
            audience: "owner",
          }),
          1,
        );
        assert.equal(
          await AuditLog.countDocuments({
            tenantId: ownerTenantId,
            action: "verification_rejected",
          }),
          1,
        );
        const rejectedOutcome = outcomeEmails.find(
          (email) =>
            email.tenantId === owner.tenantId && email.outcome === "rejected",
        );
        assert.ok(rejectedOutcome);
        assert.equal(rejectedOutcome.to, owner.email);
        assert.equal(rejectedOutcome.idType, "BVN");
        assert.equal(rejectedOutcome.idLast4, "8901");
        assert.match(String(rejectedOutcome.detail), /could not find a record/);
        assert.equal(
          JSON.stringify(rejectedOutcome).includes(VALID_SUBMISSION.idNumber),
          false,
        );

        // Two more failures hit the 3-attempts-per-24h cap.
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const again = await owner.request("/v1/tenant/verification", {
            method: "POST",
            body: VALID_SUBMISSION,
          });
          assert.equal(again.status, 200, again.text);
        }
        assert.equal(verifyCalls, 3);
        const capped = await owner.request("/v1/tenant/verification", {
          method: "POST",
          body: VALID_SUBMISSION,
        });
        assert.equal(capped.status, 429, capped.text);
        assert.equal(capped.json.message, VERIFICATION_ATTEMPT_LIMIT_MESSAGE);
        assert.equal(verifyCalls, 3);

        // Expiring old failures opens attempts again.
        await verificationSubmissionModel.updateMany(
          { tenantId: ownerTenantId, status: "rejected" },
          { $set: { failedAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } },
        );
        assert.equal(
          (await owner.request("/v1/tenant/verification")).json.body.attemptsRemaining,
          3,
        );

        // A matched record verifies the business.
        nextOutcome = { kind: "verified", referenceId: "ref-ok" };
        const verified = await owner.request("/v1/tenant/verification", {
          method: "POST",
          body: VALID_SUBMISSION,
        });
        assert.equal(verified.status, 200, verified.text);
        assert.equal(verified.json.message, "Business verified.");
        assert.equal(verified.json.body.verificationTier, 1);
        assert.equal(verified.json.body.submission.status, "verified");
        assert.equal(
          (await tenantModel.findById(ownerTenantId).lean())?.verificationTier,
          1,
        );
        assert.equal(
          await AuditLog.countDocuments({
            tenantId: ownerTenantId,
            action: "verification_approved",
          }),
          1,
        );
        assert.equal(
          await notificationModel.countDocuments({
            tenantId: ownerTenantId,
            type: "verification_approved",
          }),
          1,
        );
        const approvedOwnerEmails = outcomeEmails.filter(
          (email) =>
            email.tenantId === owner.tenantId && email.outcome === "approved",
        );
        assert.equal(approvedOwnerEmails.length, 1);
        assert.equal(approvedOwnerEmails[0]?.idType, "BVN");
        assert.equal(approvedOwnerEmails[0]?.idLast4, "8901");
        const verifiedRow = await verificationSubmissionModel
          .findOne({ tenantId: ownerTenantId, status: "verified" })
          .lean();
        assert.ok(verifiedRow);
        assert.equal(verifiedRow.providerReference, "ref-ok");
        assert.equal(verifiedRow.active, false);
        assert.equal(JSON.stringify(verifiedRow).includes(VALID_SUBMISSION.idNumber), false);

        // Owner export includes masked verification history + KYC counters
        // and never the raw submitted number.
        const exportResponse = await owner.request("/v1/auth/account/export");
        assert.equal(exportResponse.status, 200, exportResponse.text);
        assert.equal(exportResponse.headers.get("cache-control"), "no-store");
        const exported = exportResponse.json.body;
        assert.equal(exported.business.verificationTier, 1);
        assert.equal(exported.business.onlineCollectionsKobo, 0);
        assert.equal(exported.verificationSubmissions.length, 4);
        assert.equal(
          exported.verificationSubmissions.every(
            (row: { idLast4: string; failedAt?: string }) =>
              row.idLast4 === "8901",
          ),
          true,
        );
        assert.equal(
          exportResponse.text.includes(VALID_SUBMISSION.idNumber),
          false,
        );

        const againVerified = await owner.request("/v1/tenant/verification", {
          method: "POST",
          body: VALID_SUBMISSION,
        });
        assert.equal(againVerified.status, 409, againVerified.text);
        assert.equal(againVerified.json.message, VERIFICATION_ALREADY_DONE_MESSAGE);

        // A manual-review submission stays active until staff decide.
        const owner2 = await fixtures.makeUser({
          email: `manual-${randomUUID().slice(0, 8)}@example.com`,
          name: "Manual Owner",
        });
        const tenant2 = await fixtures.makeTenant({
          owner: owner2._id,
          name: "Manual Shop",
        });
        nextOutcome = {
          kind: "manual_review",
          reason: "id_restricted",
          referenceId: "ref-mr",
        };
        const manualSubmission = await submitVerificationService({
          tenantId: tenant2._id.toString(),
          ownerId: owner2._id.toString(),
          input: {
            idType: "NIN",
            idNumber: "98765432109",
            fullName: "Ada Obi",
            dateOfBirth: "1990-01-02",
          },
        });
        assert.equal(manualSubmission.success, true);
        if (!manualSubmission.success) return;
        assert.equal(manualSubmission.verification.submission?.status, "manual_review");
        assert.equal(
          manualSubmission.verification.submission?.failureReason,
          "id_restricted",
        );
        assert.equal(manualSubmission.verification.submission?.idLast4, "2109");
        assert.equal(manualSubmission.verification.attemptsRemaining, 3);
        assert.equal(
          await notificationModel.countDocuments({
            tenantId: tenant2._id,
            type: "verification_in_review",
          }),
          1,
        );
        const reviewEmail = outcomeEmails.find(
          (email) =>
            email.tenantId === tenant2._id.toString() &&
            email.outcome === "in_review",
        );
        assert.ok(reviewEmail);
        assert.equal(reviewEmail.to, owner2.email);
        assert.equal(reviewEmail.idType, "NIN");
        assert.equal(reviewEmail.idLast4, "2109");
        assert.equal(
          await AuditLog.countDocuments({
            tenantId: tenant2._id,
            action: "verification_submitted",
          }),
          1,
        );

        const duplicateInProgress = await submitVerificationService({
          tenantId: tenant2._id.toString(),
          ownerId: owner2._id.toString(),
          input: {
            idType: "NIN",
            idNumber: "98765432109",
            fullName: "Ada Obi",
            dateOfBirth: "1990-01-02",
          },
        });
        assert.deepEqual(duplicateInProgress, {
          success: false,
          status: 409,
          message: VERIFICATION_IN_PROGRESS_MESSAGE,
        });

        const manualRow = await verificationSubmissionModel
          .findOne({ tenantId: tenant2._id })
          .lean();
        assert.ok(manualRow);
        assert.equal(manualRow.active, true);
        assert.equal(manualRow.status, "manual_review");
        const submissionId = manualRow._id.toString();

        // Staff review: both admin and super_admin can list, and traders cannot.
        const adminStaff = await createTestStaffActor({ role: "admin" });
        const superAdmin = await createTestStaffActor({ role: "super_admin" });

        const traderList = await owner.request("/v1/admin/verifications");
        assert.ok([401, 403].includes(traderList.status), traderList.text);
        assert.equal(traderList.json?.body, undefined);

        const adminList = await adminStaff.request(
          "/v1/admin/verifications?status=manual_review",
        );
        assert.equal(adminList.status, 200, adminList.text);
        assert.equal(adminList.headers.get("cache-control"), "no-store");
        const listed = adminList.json.body.items.find(
          (item: { id: string }) => item.id === submissionId,
        );
        assert.ok(listed);
        assert.equal(listed.businessName, "Manual Shop");
        assert.equal(listed.ownerEmail, owner2.email);
        assert.equal(listed.idType, "NIN");
        assert.equal(listed.idLast4, "2109");
        assert.equal(listed.status, "manual_review");
        assert.equal(adminList.text.includes("98765432109"), false);

        const superList = await superAdmin.request(
          "/v1/admin/verifications?status=manual_review",
        );
        assert.equal(superList.status, 200, superList.text);
        assert.ok(
          superList.json.body.items.some(
            (item: { id: string }) => item.id === submissionId,
          ),
        );
        // Strict query rejects unknown keys and out-of-range limits.
        const unknownListQuery = await adminStaff.request(
          "/v1/admin/verifications?tenantId=abc",
        );
        assert.equal(unknownListQuery.status, 400, unknownListQuery.text);
        const badLimit = await adminStaff.request(
          "/v1/admin/verifications?limit=101",
        );
        assert.equal(badLimit.status, 400, badLimit.text);

        // Business detail carries the verification card.
        const detail = await adminStaff.request(
          `/v1/admin/businesses/${tenant2._id.toString()}`,
        );
        assert.equal(detail.status, 200, detail.text);
        assert.equal(detail.json.body.verification.tier, 0);
        assert.equal(detail.json.body.verification.capped, false);
        assert.equal(detail.json.body.verification.latestSubmission.id, submissionId);
        assert.equal(detail.json.body.verification.latestSubmission.idLast4, "2109");
        assert.equal(detail.text.includes("98765432109"), false);

        // Validation: exact confirmation and reason for reject.
        const approveBadConfirm = await adminStaff.request(
          `/v1/admin/verifications/${submissionId}/approve`,
          { method: "POST", body: { confirmation: "YES" } },
        );
        assert.equal(approveBadConfirm.status, 400, approveBadConfirm.text);
        const rejectNoReason = await superAdmin.request(
          `/v1/admin/verifications/${submissionId}/reject`,
          { method: "POST", body: { confirmation: "REJECT" } },
        );
        assert.equal(rejectNoReason.status, 400, rejectNoReason.text);
        const rejectLongReason = await superAdmin.request(
          `/v1/admin/verifications/${submissionId}/reject`,
          {
            method: "POST",
            body: { confirmation: "REJECT", reason: "x".repeat(301) },
          },
        );
        assert.equal(rejectLongReason.status, 400, rejectLongReason.text);
        const rejectBadConfirm = await superAdmin.request(
          `/v1/admin/verifications/${submissionId}/reject`,
          {
            method: "POST",
            body: { confirmation: "APPROVE", reason: "Mismatch" },
          },
        );
        assert.equal(rejectBadConfirm.status, 400, rejectBadConfirm.text);

        // An `admin` (not only super_admin) approves.
        const approved = await adminStaff.request(
          `/v1/admin/verifications/${submissionId}/approve`,
          {
            method: "POST",
            body: { confirmation: "APPROVE", reason: "Verified with ID" },
          },
        );
        assert.equal(approved.status, 200, approved.text);
        assert.equal(approved.json.message, "Verification approved.");
        assert.deepEqual(approved.json.body, { changed: true });
        assert.equal(
          (await tenantModel.findById(tenant2._id).lean())?.verificationTier,
          1,
        );
        const approvedRow = await verificationSubmissionModel
          .findById(submissionId)
          .lean();
        assert.ok(approvedRow);
        assert.equal(approvedRow.status, "verified");
        assert.equal(approvedRow.active, false);
        assert.equal(approvedRow.reviewerRole, "admin");
        assert.equal(approvedRow.reviewReason, "Verified with ID");
        assert.ok(approvedRow.reviewedAt instanceof Date);
        const reviewAudit = await AuditLog.find({
          tenantId: tenant2._id,
          action: "admin_verification_approved",
        }).lean();
        assert.equal(reviewAudit.length, 1);
        assert.equal(reviewAudit[0]?.actorId?.toString(), adminStaff.userId);
        assert.equal(reviewAudit[0]?.actorRole, "admin");
        assert.equal(reviewAudit[0]?.targetId, submissionId);
        assert.equal(
          await notificationModel.countDocuments({
            tenantId: tenant2._id,
            type: "verification_approved",
          }),
          1,
        );
        assert.equal(
          outcomeEmails.filter(
            (email) =>
              email.tenantId === tenant2._id.toString() &&
              email.outcome === "approved",
          ).length,
          1,
        );

        // Idempotent approval: no second audit row or notification.
        const approvedAgain = await superAdmin.request(
          `/v1/admin/verifications/${submissionId}/approve`,
          { method: "POST", body: { confirmation: "APPROVE" } },
        );
        assert.equal(approvedAgain.status, 200, approvedAgain.text);
        assert.equal(approvedAgain.json.message, "Verification was already approved.");
        assert.deepEqual(approvedAgain.json.body, { changed: false });
        assert.equal(
          await AuditLog.countDocuments({
            tenantId: tenant2._id,
            action: "admin_verification_approved",
          }),
          1,
        );
        assert.equal(
          await notificationModel.countDocuments({
            tenantId: tenant2._id,
            type: "verification_approved",
          }),
          1,
        );
        assert.equal(
          outcomeEmails.filter(
            (email) =>
              email.tenantId === tenant2._id.toString() &&
              email.outcome === "approved",
          ).length,
          1,
        );
        const rejectApproved = await superAdmin.request(
          `/v1/admin/verifications/${submissionId}/reject`,
          {
            method: "POST",
            body: { confirmation: "REJECT", reason: "Too late" },
          },
        );
        assert.equal(rejectApproved.status, 409, rejectApproved.text);

        // Super-admin rejection keeps the trader unverified and notifies them.
        const owner3 = await fixtures.makeUser({
          email: `reject-${randomUUID().slice(0, 8)}@example.com`,
          name: "Reject Owner",
        });
        const tenant3 = await fixtures.makeTenant({
          owner: owner3._id,
          name: "Reject Shop",
        });
        nextOutcome = {
          kind: "manual_review",
          reason: "duplicate_check",
          referenceId: "ref-dup",
        };
        const review3 = await submitVerificationService({
          tenantId: tenant3._id.toString(),
          ownerId: owner3._id.toString(),
          input: {
            idType: "BVN",
            idNumber: "11112222333",
            fullName: "Bola Adamu",
            dateOfBirth: "1985-06-15",
          },
        });
        assert.equal(review3.success, true);
        if (!review3.success) return;
        const row3 = await verificationSubmissionModel
          .findOne({ tenantId: tenant3._id, status: "manual_review" })
          .lean();
        assert.ok(row3);
        const submission3Id = row3._id.toString();

        const rejectedReview = await superAdmin.request(
          `/v1/admin/verifications/${submission3Id}/reject`,
          {
            method: "POST",
            body: {
              confirmation: "REJECT",
              reason: "Name mismatch on document",
            },
          },
        );
        assert.equal(rejectedReview.status, 200, rejectedReview.text);
        assert.equal(rejectedReview.json.message, "Verification rejected.");
        assert.deepEqual(rejectedReview.json.body, { changed: true });
        assert.equal(
          (await tenantModel.findById(tenant3._id).lean())?.verificationTier,
          0,
        );
        const rejected3Row = await verificationSubmissionModel
          .findById(submission3Id)
          .lean();
        assert.ok(rejected3Row);
        assert.equal(rejected3Row.status, "rejected");
        assert.equal(rejected3Row.active, false);
        assert.equal(rejected3Row.reviewerRole, "super_admin");
        assert.equal(rejected3Row.reviewReason, "Name mismatch on document");
        // A staff rejection must not consume a provider attempt.
        assert.equal(rejected3Row.failedAt, undefined);
        const afterAdminReject = await getVerificationStatusService(
          tenant3._id.toString(),
        );
        assert.equal(afterAdminReject.success, true);
        if (afterAdminReject.success) {
          assert.equal(afterAdminReject.verification.attemptsRemaining, 3);
          assert.equal(afterAdminReject.verification.attemptsUsed, 0);
        }
        const rejectAudit = await AuditLog.find({
          tenantId: tenant3._id,
          action: "admin_verification_rejected",
        }).lean();
        assert.equal(rejectAudit.length, 1);
        assert.equal(rejectAudit[0]?.actorId?.toString(), superAdmin.userId);
        assert.equal(rejectAudit[0]?.actorRole, "super_admin");
        assert.equal(
          JSON.stringify(await verificationSubmissionModel.find({ tenantId: tenant3._id }).lean()).includes("11112222333"),
          false,
        );
        assert.equal(
          await notificationModel.countDocuments({
            tenantId: tenant3._id,
            type: "verification_rejected",
          }),
          1,
        );
        const rejectionOutcome = outcomeEmails.find(
          (email) =>
            email.tenantId === tenant3._id.toString() &&
            email.outcome === "rejected",
        );
        assert.ok(rejectionOutcome);
        assert.equal(rejectionOutcome.to, owner3.email);
        assert.equal(rejectionOutcome.detail, "Name mismatch on document");
        assert.equal(
          JSON.stringify(rejectionOutcome).includes("11112222333"),
          false,
        );

        const rejectedReviewAgain = await superAdmin.request(
          `/v1/admin/verifications/${submission3Id}/reject`,
          {
            method: "POST",
            body: { confirmation: "REJECT", reason: "Other reason" },
          },
        );
        assert.equal(rejectedReviewAgain.status, 200, rejectedReviewAgain.text);
        assert.equal(rejectedReviewAgain.json.body.changed, false);
        assert.equal(
          await AuditLog.countDocuments({
            tenantId: tenant3._id,
            action: "admin_verification_rejected",
          }),
          1,
        );
        const approveRejected = await adminStaff.request(
          `/v1/admin/verifications/${submission3Id}/approve`,
          { method: "POST", body: { confirmation: "APPROVE" } },
        );
        assert.equal(approveRejected.status, 409, approveRejected.text);

        // A rejected submission releases the active slot, so the trader can
        // try again with a fresh attempt.
        nextOutcome = { kind: "verified", referenceId: "ref-ok-3" };
        const retry3 = await submitVerificationService({
          tenantId: tenant3._id.toString(),
          ownerId: owner3._id.toString(),
          input: {
            idType: "BVN",
            idNumber: "11112222333",
            fullName: "Bola Adamu",
            dateOfBirth: "1985-06-15",
          },
        });
        assert.equal(retry3.success, true);
        if (retry3.success) {
          assert.equal(retry3.verification.verificationTier, 1);
        }

        // An orphaned old `pending` row (crash mid-provider call) is released
        // instead of blocking the owner forever.
        const owner4 = await fixtures.makeUser({
          email: `stale-${randomUUID().slice(0, 8)}@example.com`,
          name: "Stale Owner",
        });
        const tenant4 = await fixtures.makeTenant({
          owner: owner4._id,
          name: "Stale Shop",
        });
        await verificationSubmissionModel.create({
          tenantId: tenant4._id,
          ownerId: owner4._id,
          idType: "BVN",
          idLast4: "4444",
          status: "pending",
          active: true,
          provider: "prembly",
          submittedAt: new Date(Date.now() - 11 * 60 * 1000),
        });
        nextOutcome = { kind: "verified", referenceId: "ref-stale" };
        const staleRetry = await submitVerificationService({
          tenantId: tenant4._id.toString(),
          ownerId: owner4._id.toString(),
          input: {
            idType: "BVN",
            idNumber: "55556666777",
            fullName: "Tunde Bakare",
            dateOfBirth: "1992-03-04",
          },
        });
        assert.equal(staleRetry.success, true);
        if (staleRetry.success) {
          assert.equal(staleRetry.verification.verificationTier, 1);
          assert.equal(staleRetry.verification.submission?.idLast4, "6777");
        }
        assert.equal(
          await verificationSubmissionModel.countDocuments({
            tenantId: tenant4._id,
            idLast4: "4444",
          }),
          0,
        );
      });
    } finally {
      premblyProvider.isConfigured = originalIsConfigured;
      premblyProvider.verify = originalVerify;
      EmailService.sendVerificationOutcomeEmail = originalOutcomeEmail;
    }
  } finally {
    await db.close();
  }
});
