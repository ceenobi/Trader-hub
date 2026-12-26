import assert from "node:assert/strict";
import { Types } from "mongoose";
import { test } from "node:test";
import { connectTestDb } from "./test-db.js";

/**
 * End-to-end contract for the read-only admin portal: every successful read
 * records exactly one audit row with safe metadata, responses never leak
 * credentials/customer PII/raw webhook data, and filters/paging behave as
 * specified against real MongoDB rows.
 */
test("admin portal: overview, businesses, detail, audit, operations and webhook events contracts", async (t) => {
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
      { default: memberModel },
      { default: storeModel },
      { default: AuditLog },
      { WebhookEvent },
      { default: CronHeartbeat },
      { default: EmailQueue },
      { default: Payment },
      { default: subscriptionModel },
      { default: subscriptionPaymentModel },
      { recordAudit },
      { CRON_JOBS, CRON_LABELS },
      { env },
    ] = await Promise.all([
      import("./http-harness.js"),
      import("../models/auth-user.model.js"),
      import("../models/tenant.model.js"),
      import("../models/member.model.js"),
      import("../models/store.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/webhook-event.model.js"),
      import("../models/cron-heartbeat.model.js"),
      import("../models/email.model.js"),
      import("../models/payment.model.js"),
      import("../models/subscription.model.js"),
      import("../models/subscription-payment.model.js"),
      import("../services/audit.service.js"),
      import("../libs/admin-alerts.js"),
      import("../config/keys.js"),
    ]);

    const now = new Date();
    const hoursAgo = (hours: number) =>
      new Date(now.getTime() - hours * 60 * 60 * 1000);
    const minutesAgo = (minutes: number) =>
      new Date(now.getTime() - minutes * 60 * 1000);
    const daysFromNow = (days: number) =>
      new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

    // Staff actor (enrolled admin) exercises the read-only API.
    const staff = await createTestStaffActor({
      role: "admin",
      twoFactorEnabled: true,
    });
    const staffObjectId = new Types.ObjectId(staff.userId);

    // --- Seed businesses -------------------------------------------------
    const trader = await createTestActor({
      name: "Ada Owner",
      tenantName: "Ada's Fabrics",
    });
    const tenantAId = new Types.ObjectId(trader.tenantId);

    const ownerBId = new Types.ObjectId();
    await authUserModel.collection.insertOne({
      _id: ownerBId,
      name: "Chidi (Phones)",
      email: "chidi@example.com",
      phone: "+2348012345678",
      role: "user",
      emailVerified: true,
      isOnboarded: true,
      createdAt: now,
      updatedAt: now,
    });
    const tenantB = await tenantModel.create({
      name: "Chidi Phones",
      owner: ownerBId,
      suspendedAt: hoursAgo(12),
      suspendedReason: "Fraud review",
      suspendedBy: staffObjectId,
      lostChargebackCount: 2,
      aiEnabled: true,
    });

    const ownerCId = new Types.ObjectId();
    await authUserModel.collection.insertOne({
      _id: ownerCId,
      name: "Bola Owner",
      email: "bola@example.com",
      phone: "+2348099999999",
      role: "user",
      emailVerified: true,
      isOnboarded: true,
      createdAt: now,
      updatedAt: now,
    });
    const tenantC = await tenantModel.create({
      name: "Bola Mart",
      owner: ownerCId,
      paymentsSuspendedAt: hoursAgo(6),
      paymentsSuspendedReason: "Chargeback limit reached",
    });

    const tenantAObjectId = tenantAId;
    const tenantBObjectId = tenantB._id as Types.ObjectId;
    const tenantCObjectId = tenantC._id as Types.ObjectId;

    // Subscriptions: A active (not drifted), B past_due, C trialing+drifted.
    await subscriptionModel.create({
      tenant: tenantAObjectId,
      provider: "paystack",
      planId: "monthly",
      status: "active",
      currentPeriodEnd: daysFromNow(20),
      willRenew: true,
      providerSubscriptionCode: "SUB_SECRET_CODE_A",
      providerCustomerCode: "CUS_SECRET_CODE_A",
    });
    await subscriptionModel.create({
      tenant: tenantBObjectId,
      provider: "paystack",
      planId: "six-months",
      status: "past_due",
      currentPeriodEnd: daysFromNow(-1),
      willRenew: false,
      providerSubscriptionCode: "SUB_SECRET_CODE_B",
      providerCustomerCode: "CUS_SECRET_CODE_B",
    });
    await subscriptionModel.create({
      tenant: tenantCObjectId,
      provider: "paystack",
      planId: "annual",
      status: "trialing",
      trialStartedAt: daysFromNow(-9),
      trialEndsAt: daysFromNow(-2),
      willRenew: true,
      providerSubscriptionCode: "SUB_SECRET_CODE_C",
    });

    // Tenant A support data: stores (2 active + 1 archived), team (owner +
    // active manager + removed staff), products, customers, invoices, payments.
    await storeModel.collection.insertMany([
      {
        tenantId: tenantAObjectId,
        owner: new Types.ObjectId(trader.userId),
        businessName: "Main Store",
        archivedAt: null,
      },
      {
        tenantId: tenantAObjectId,
        owner: new Types.ObjectId(trader.userId),
        businessName: "Annex Store",
        archivedAt: null,
      },
      {
        tenantId: tenantAObjectId,
        owner: new Types.ObjectId(trader.userId),
        businessName: "Old Store",
        archivedAt: hoursAgo(48),
      },
    ]);

    const managerId = new Types.ObjectId();
    const removedId = new Types.ObjectId();
    await authUserModel.collection.insertMany([
      {
        _id: managerId,
        name: "Manager Mary",
        email: "mary@example.com",
        role: "user",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: removedId,
        name: "Removed Rob",
        email: "rob@example.com",
        role: "user",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await memberModel.collection.insertMany([
      {
        _id: new Types.ObjectId(),
        organizationId: tenantAObjectId,
        userId: managerId,
        role: "manager",
        status: "active",
        createdAt: minutesAgo(20),
      },
      {
        _id: new Types.ObjectId(),
        organizationId: tenantAObjectId,
        userId: removedId,
        role: "staff",
        status: "removed",
        createdAt: minutesAgo(10),
      },
    ]);

    await storeModel.db
      .collection("products")
      .insertMany([{ tenantId: tenantAObjectId }, { tenantId: tenantAObjectId }]);
    await storeModel.db.collection("customers").insertOne({
      tenantId: tenantAObjectId,
      name: "Customer Secret Name",
      email: "customer-secret@example.com",
      phone: "+2348000001111",
    });
    await storeModel.db
      .collection("invoices")
      .insertOne({ tenantId: tenantAObjectId, number: "INV-SECRET" });

    await Payment.collection.insertMany([
      {
        tenantId: tenantAObjectId,
        invoiceId: new Types.ObjectId(),
        provider: "cash",
        reference: "PAY-PENDING-1",
        amountKobo: 50_000,
        status: "pending",
        allocations: [],
        refundedKobo: 0,
        refunds: [],
        createdAt: minutesAgo(45),
        updatedAt: minutesAgo(45),
      },
      {
        tenantId: tenantAObjectId,
        invoiceId: new Types.ObjectId(),
        provider: "cash",
        reference: "PAY-PENDING-2",
        amountKobo: 50_000,
        status: "pending",
        allocations: [],
        refundedKobo: 0,
        refunds: [],
        createdAt: minutesAgo(5),
        updatedAt: minutesAgo(5),
      },
      {
        tenantId: tenantAObjectId,
        invoiceId: new Types.ObjectId(),
        provider: "cash",
        reference: "PAY-SUCCEEDED-1",
        amountKobo: 50_000,
        status: "succeeded",
        allocations: [],
        refundedKobo: 0,
        refunds: [],
        createdAt: minutesAgo(15),
        updatedAt: minutesAgo(15),
      },
    ]);

    await subscriptionPaymentModel.collection.insertMany([
      {
        _id: new Types.ObjectId(),
        tenant: tenantAObjectId,
        planId: "monthly",
        provider: "paystack",
        reference: "SP-1",
        amount: 500_000,
        currency: "NGN",
        status: "succeeded",
        paidAt: daysFromNow(-20),
        periodEnd: daysFromNow(10),
        authorizationUrl: "https://checkout.example/secret-url",
        createdAt: daysFromNow(-20),
        updatedAt: daysFromNow(-20),
      },
      {
        _id: new Types.ObjectId(),
        tenant: tenantAObjectId,
        planId: "monthly",
        provider: "paystack",
        reference: "SP-2",
        amount: 500_000,
        currency: "NGN",
        status: "succeeded",
        paidAt: daysFromNow(-10),
        periodEnd: daysFromNow(20),
        authorizationUrl: "https://checkout.example/secret-url-2",
        createdAt: daysFromNow(-10),
        updatedAt: daysFromNow(-10),
      },
    ]);

    // Tenant audit history (owner actions) plus a staff platform action.
    await recordAudit({
      tenantId: tenantAId.toString(),
      actorId: trader.userId,
      actorRole: "owner",
      action: "product_created",
      targetType: "product",
      targetId: new Types.ObjectId().toString(),
      summary: "Added Rice",
      metadata: { name: "Rice" },
      ip: "198.51.100.10",
      userAgent: "admin-portal-test",
    });
    await recordAudit({
      tenantId: tenantAId.toString(),
      actorId: trader.userId,
      actorRole: "owner",
      action: "payment_recorded",
      targetType: "payment",
      targetId: new Types.ObjectId().toString(),
      summary: "Recorded payment",
      metadata: { amountKobo: 250_000 },
      ip: "198.51.100.10",
      userAgent: "admin-portal-test",
    });
    await recordAudit({
      tenantId: null,
      actorId: staff.userId,
      actorRole: "admin",
      action: "admin_users_listed",
      targetType: "user",
      summary: "Listed every user account",
      metadata: { count: 3 },
      ip: "198.51.100.11",
      userAgent: "admin-portal-test",
    });

    // Fresh heartbeats so the overview doesn't raise a cron alert.
    await CronHeartbeat.collection.insertMany(
      CRON_JOBS.map((job) => ({
        job,
        status: "ok",
        ranAt: now,
        durationMs: 10,
        summary: { ok: 1 },
      })),
    );

    // Email queue: recent queued item and one dead failure.
    await EmailQueue.collection.insertMany([
      {
        to: "recipient@example.com",
        subject: "Queued mail",
        html: "<p>Queued</p>",
        status: "queued",
        retryCount: 0,
        maxRetries: 5,
        queuedAt: minutesAgo(2),
        createdAt: minutesAgo(2),
      },
      {
        to: "dead@example.com",
        subject: "Dead mail",
        html: "<p>Dead</p>",
        status: "failed",
        retryCount: 5,
        maxRetries: 5,
        lastError: "smtp rejected",
        queuedAt: minutesAgo(25),
        failedAt: minutesAgo(5),
        createdAt: minutesAgo(25),
      },
    ]);

    // Webhook events: 3 within 24h (one platform mismatch) and 1 old ignored.
    const webhookNewest = hoursAgo(1);
    const webhookSecond = hoursAgo(2);
    const webhookThird = hoursAgo(3);
    await WebhookEvent.collection.insertMany([
      {
        provider: "paystack",
        eventType: "charge.success",
        reference: "REF-A-1",
        tenantId: tenantAObjectId,
        outcome: "applied",
        createdAt: webhookNewest,
      },
      {
        provider: "paystack",
        eventType: "charge.success",
        reference: "REF-A-2",
        tenantId: tenantAObjectId,
        outcome: "error",
        createdAt: webhookSecond,
      },
      {
        provider: "paystack",
        eventType: "charge.success",
        reference: "REF-M",
        outcome: "mismatch",
        createdAt: webhookThird,
      },
      {
        provider: "paystack",
        eventType: "charge.success",
        reference: "REF-OLD",
        outcome: "ignored",
        createdAt: hoursAgo(50),
      },
    ]);

    const assertNoStore = (response: { headers: Headers }, label: string) => {
      assert.equal(
        response.headers.get("cache-control"),
        "no-store",
        `${label} must be no-store`,
      );
    };

    await withServer(async (baseUrl) => {
      // --- Overview ------------------------------------------------------
      const overviewResponse = await staff.request("/v1/admin/overview");
      assert.equal(overviewResponse.status, 200);
      assertNoStore(overviewResponse, "overview");
      assert.equal(typeof overviewResponse.json.body.generatedAt, "string");
      assertNoStore(
        await staff.request("/v1/admin/overview"),
        "overview repeat",
      );

      const overview = overviewResponse.json.body;
      assert.equal(overview.businesses.total, 3);
      assert.equal(overview.businesses.active, 1);
      assert.equal(overview.businesses.suspended, 1);
      assert.equal(overview.businesses.paymentsPaused, 1);

      assert.equal(overview.subscriptions.total, 3);
      assert.deepEqual(overview.subscriptions.byStatus, {
        pending: 0,
        trialing: 1,
        active: 1,
        past_due: 1,
        non_renewing: 0,
        expired: 0,
      });
      assert.equal(overview.subscriptions.pastDue, 1);
      assert.equal(overview.subscriptions.drift, 1);

      assert.equal(overview.webhooks.windowHours, 24);
      assert.equal(overview.webhooks.total, 3);
      assert.deepEqual(overview.webhooks.byOutcome, {
        applied: 1,
        duplicate: 0,
        error: 1,
        ignored: 0,
        mismatch: 1,
      });
      assert.equal(
        new Date(overview.webhooks.lastReceivedAt).toISOString(),
        webhookNewest.toISOString(),
      );

      assert.equal(overview.email.queued, 1);
      assert.equal(overview.email.sending, 0);
      assert.equal(overview.email.retryingFailed, 0);
      assert.equal(overview.email.deadFailed, 1);
      assert.equal(
        new Date(overview.email.oldestQueuedAt).toISOString(),
        minutesAgo(2).toISOString(),
      );

      assert.deepEqual(overview.crons, { staleJobs: 0, errorJobs: 0 });
      assert.equal(overview.stalePendingPayments, 1);

      const alertByCode = new Map(
        overview.alerts.map((alert: any) => [alert.code, alert]),
      );
      for (const [code, severity, count] of [
        ["webhook_errors", "high", 1],
        ["webhook_mismatches", "high", 1],
        ["subscription_past_due", "high", 1],
        ["subscription_drift", "high", 1],
        ["email_dead_failures", "high", 1],
        ["stale_pending_payments", "medium", 1],
        ["businesses_suspended", "low", 1],
      ] as const) {
        const alert = alertByCode.get(code) as any;
        assert.ok(alert, `expected alert ${code}`);
        assert.equal(alert.severity, severity);
        assert.equal(alert.count, count);
      }
      // High severity first, then medium, then low.
      const rank = { high: 0, medium: 1, low: 2 } as const;
      for (let index = 1; index < overview.alerts.length; index += 1) {
        assert.ok(
          rank[overview.alerts[index - 1].severity as keyof typeof rank] <=
            rank[overview.alerts[index].severity as keyof typeof rank],
        );
      }

      // Recent admin activity only contains platform staff rows; the tenant
      // owner rows and this request's own audit row (written after fetch) are
      // absent.
      assert.ok(Array.isArray(overview.recentAdminActivity));
      assert.ok(
        overview.recentAdminActivity.some(
          (row: any) => row.summary === "Listed every user account",
        ),
      );
      for (const row of overview.recentAdminActivity) {
        assert.ok(row.actorRole === "admin" || row.actorRole === "super_admin");
        assert.notEqual(row.action, "admin_overview_viewed");
        assert.notEqual(row.summary, "Added Rice");
      }

      const overviewAuditRows = await AuditLog.find({
        actorId: staffObjectId,
        action: "admin_overview_viewed",
      }).lean();
      assert.equal(overviewAuditRows.length, 2);
      assert.equal(overviewAuditRows[0].actorRole, "admin");
      assert.equal(overviewAuditRows[0].tenantId, null);
      assert.equal(overviewAuditRows[0].targetType, "platform");
      assert.equal(overviewAuditRows[0].summary, "Viewed the platform overview");
      assert.deepEqual(overviewAuditRows[0].metadata, {
        alerts: overview.alerts.length,
      });

      // --- Businesses list ------------------------------------------------
      const listResponse = await staff.request("/v1/admin/businesses");
      assert.equal(listResponse.status, 200);
      assertNoStore(listResponse, "businesses list");
      const list = listResponse.json.body;
      assert.equal(list.page, 1);
      assert.equal(list.limit, 20);
      assert.equal(list.total, 3);
      assert.equal(list.items.length, 3);
      const itemA = list.items.find(
        (item: any) => item.id === tenantAId.toString(),
      );
      const itemB = list.items.find(
        (item: any) => item.id === tenantBObjectId.toString(),
      );
      const itemC = list.items.find(
        (item: any) => item.id === tenantCObjectId.toString(),
      );
      assert.ok(itemA && itemB && itemC);
      assert.equal(itemA.status, "active");
      assert.equal(itemA.owner.email, trader.email);
      assert.equal(itemA.owner.name, "Ada Owner");
      assert.match(itemA.owner.phone, /^\+234/);
      assert.equal(itemA.subscription.status, "active");
      assert.equal(itemA.subscription.planId, "monthly");
      assert.equal(itemA.subscription.willRenew, true);
      assert.equal(typeof itemA.subscription.currentPeriodEnd, "string");
      assert.deepEqual(itemA.counts, { stores: 2, members: 2 });
      assert.equal(itemB.status, "suspended");
      assert.equal(itemB.suspendedReason, "Fraud review");
      assert.equal(itemB.subscription.status, "past_due");
      assert.deepEqual(itemB.counts, { stores: 0, members: 0 });
      assert.equal(itemC.status, "payments_paused");
      assert.equal(itemC.paymentsSuspendedReason, "Chargeback limit reached");
      assert.equal(itemC.subscription.status, "trialing");
      assert.equal(typeof itemC.subscription.trialEndsAt, "string");

      // Search matches owner email/name and escapes regex metacharacters.
      const searchByEmail = await staff.request(
        "/v1/admin/businesses?search=bola%40example.com",
      );
      assert.equal(searchByEmail.status, 200);
      assert.deepEqual(
        searchByEmail.json.body.items.map((item: any) => item.id),
        [tenantCObjectId.toString()],
      );
      const escapedSearch = await staff.request(
        `/v1/admin/businesses?search=${encodeURIComponent("Chidi (Phones")}`,
      );
      assert.equal(escapedSearch.status, 200);
      assert.deepEqual(
        escapedSearch.json.body.items.map((item: any) => item.id),
        [tenantBObjectId.toString()],
      );
      const noMatch = await staff.request(
        `/v1/admin/businesses?search=${encodeURIComponent("a+b*c?[")}`,
      );
      assert.equal(noMatch.status, 200);
      assert.equal(noMatch.json.body.total, 0);
      assert.deepEqual(noMatch.json.body.items, []);

      // Standing filters are disjoint and subscriptionStatus narrows tenants.
      const activeOnly = await staff.request(
        "/v1/admin/businesses?status=active",
      );
      assert.deepEqual(
        activeOnly.json.body.items.map((item: any) => item.id),
        [tenantAId.toString()],
      );
      const suspendedOnly = await staff.request(
        "/v1/admin/businesses?status=suspended",
      );
      assert.deepEqual(
        suspendedOnly.json.body.items.map((item: any) => item.id),
        [tenantBObjectId.toString()],
      );
      const pausedOnly = await staff.request(
        "/v1/admin/businesses?status=payments_paused",
      );
      assert.deepEqual(
        pausedOnly.json.body.items.map((item: any) => item.id),
        [tenantCObjectId.toString()],
      );
      const pastDueOnly = await staff.request(
        "/v1/admin/businesses?subscriptionStatus=past_due",
      );
      assert.deepEqual(
        pastDueOnly.json.body.items.map((item: any) => item.id),
        [tenantBObjectId.toString()],
      );
      const activeSub = await staff.request(
        "/v1/admin/businesses?subscriptionStatus=active",
      );
      assert.deepEqual(
        activeSub.json.body.items.map((item: any) => item.id),
        [tenantAId.toString()],
      );

      // Pagination.
      const page1 = await staff.request(
        "/v1/admin/businesses?page=1&limit=1",
      );
      const page2 = await staff.request(
        "/v1/admin/businesses?page=2&limit=1",
      );
      assert.equal(page1.json.body.items.length, 1);
      assert.equal(page2.json.body.items.length, 1);
      assert.equal(page1.json.body.page, 1);
      assert.equal(page2.json.body.page, 2);
      assert.equal(page2.json.body.limit, 1);
      assert.equal(page2.json.body.total, 3);
      assert.notEqual(page1.json.body.items[0].id, page2.json.body.items[0].id);

      // The list audit row records filters and hasSearch, never the search text.
      const searchedListAudit = await AuditLog.findOne({
        action: "admin_businesses_listed",
        actorId: staffObjectId,
        "metadata.hasSearch": true,
        "metadata.total": 1,
        "metadata.rows": 1,
        "metadata.status": { $exists: false },
        "metadata.subscriptionStatus": { $exists: false },
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(searchedListAudit);
      assert.deepEqual(searchedListAudit.metadata, {
        page: 1,
        limit: 20,
        rows: 1,
        total: 1,
        hasSearch: true,
      });
      assert.equal(
        JSON.stringify(searchedListAudit).includes("Chidi (Phones"),
        false,
      );
      assert.equal(
        JSON.stringify(searchedListAudit).includes("bola@example.com"),
        false,
      );

      // A standing filter is recorded by name, without a search flag.
      const statusListAudit = await AuditLog.findOne({
        action: "admin_businesses_listed",
        actorId: staffObjectId,
        "metadata.status": "suspended",
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(statusListAudit);
      assert.deepEqual(statusListAudit.metadata, {
        page: 1,
        limit: 20,
        rows: 1,
        total: 1,
        hasSearch: false,
        status: "suspended",
      });
      assert.equal(
        "subscriptionStatus" in (statusListAudit.metadata as object),
        false,
      );

      // Validation failures never reach the controller.
      const businessAuditBeforeInvalid = await AuditLog.countDocuments({
        action: "admin_businesses_listed",
      });
      for (const query of [
        "?bogus=1",
        "?page=0",
        "?limit=101",
        "?status=unknown",
        "?subscriptionStatus=unknown",
      ]) {
        const bad = await staff.request(
          `/v1/admin/businesses${query}`,
        );
        assert.equal(bad.status, 400, `${query} should be rejected`);
      }
      assert.equal(
        await AuditLog.countDocuments({ action: "admin_businesses_listed" }),
        businessAuditBeforeInvalid,
      );

      // --- Business detail ------------------------------------------------
      const detailResponse = await staff.request(
        `/v1/admin/businesses/${tenantAId.toString()}`,
      );
      assert.equal(detailResponse.status, 200);
      assertNoStore(detailResponse, "business detail");
      const detail = detailResponse.json.body;

      assert.equal(detail.business.id, tenantAId.toString());
      assert.equal(detail.business.name, "Ada's Fabrics");
      assert.equal(detail.business.status, "active");
      assert.equal(detail.business.isActive, true);
      assert.equal(detail.business.suspendedAt, null);
      assert.equal(detail.business.paymentsSuspendedAt, null);
      assert.equal(detail.business.lostChargebackCount, 0);
      assert.equal(detail.business.aiEnabled, false);
      assert.equal(typeof detail.business.createdAt, "string");
      assert.equal(typeof detail.business.updatedAt, "string");

      assert.equal(detail.owner.id, trader.userId);
      assert.equal(detail.owner.name, "Ada Owner");
      assert.equal(detail.owner.email, trader.email);
      assert.match(detail.owner.phone, /^\+234/);
      assert.equal(detail.owner.emailVerified, true);
      assert.equal(detail.owner.isSuspended, false);
      assert.equal(detail.owner.twoFactorEnabled, false);
      assert.equal(detail.owner.lastLoginAt, null);

      assert.equal(detail.team.length, 3);
      const teamByUserId = new Map(
        detail.team.map((member: any) => [member.userId, member]),
      );
      assert.equal(teamByUserId.get(trader.userId)?.role, "owner");
      assert.equal(teamByUserId.get(trader.userId)?.status, "active");
      assert.equal(teamByUserId.get(managerId.toString())?.name, "Manager Mary");
      assert.equal(teamByUserId.get(managerId.toString())?.role, "manager");
      assert.equal(teamByUserId.get(managerId.toString())?.status, "active");
      assert.equal(teamByUserId.get(managerId.toString())?.email, "mary@example.com");
      assert.equal(teamByUserId.get(removedId.toString())?.status, "removed");
      assert.equal(teamByUserId.get(removedId.toString())?.name, "Removed Rob");

      assert.equal(detail.subscription.status, "active");
      assert.equal(detail.subscription.planId, "monthly");
      assert.equal(detail.subscription.provider, "paystack");
      assert.equal(detail.subscription.willRenew, true);
      assert.equal(detail.subscription.providerSubscriptionCodePresent, true);
      assert.equal(detail.subscription.providerCustomerCodePresent, true);
      assert.equal("providerSubscriptionCode" in detail.subscription, false);
      assert.equal("providerCustomerCode" in detail.subscription, false);
      assert.equal("planCode" in detail.subscription, false);

      assert.deepEqual(detail.counts, {
        stores: { total: 3, active: 2 },
        products: 2,
        customers: 1,
        invoices: 1,
        pendingPayments: 2,
      });

      assert.equal(detail.recentPayments.length, 2);
      assert.deepEqual(
        detail.recentPayments.map((payment: any) => payment.reference),
        ["SP-2", "SP-1"],
      );
      for (const payment of detail.recentPayments) {
        assert.deepEqual(Object.keys(payment).sort(), [
          "amount",
          "createdAt",
          "currency",
          "id",
          "paidAt",
          "periodEnd",
          "planId",
          "reference",
          "status",
        ]);
        assert.equal(payment.amount, 500_000);
        assert.equal(payment.currency, "NGN");
        assert.equal("authorizationUrl" in payment, false);
      }

      assert.ok(detail.recentActivity.length >= 2);
      assert.ok(detail.recentActivity.length <= 5);
      for (const item of detail.recentActivity) {
        assert.deepEqual(item.tenant, {
          id: tenantAId.toString(),
          name: "Ada's Fabrics",
        });
      }
      assert.ok(
        detail.recentActivity.some(
          (item: any) =>
            item.action === "product_created" && item.summary === "Added Rice",
        ),
      );

      const serializedDetail = JSON.stringify(detail);
      for (const forbidden of [
        "SUB_SECRET_CODE_A",
        "CUS_SECRET_CODE_A",
        "checkout.example",
        "Customer Secret Name",
        "customer-secret@example.com",
        "INV-SECRET",
        "passwordHash",
        '"passwordHash"',
        '"password":',
        '"account":',
      ]) {
        assert.equal(
          serializedDetail.includes(forbidden),
          false,
          `business detail leaked ${forbidden}`,
        );
      }

      const detailAudit = await AuditLog.findOne({
        actorId: staffObjectId,
        action: "admin_business_viewed",
        tenantId: tenantAId,
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(detailAudit);
      assert.equal(detailAudit.targetType, "tenant");
      assert.equal(detailAudit.targetId, tenantAId.toString());
      assert.equal(detailAudit.summary, "Viewed Ada's Fabrics");
      assert.deepEqual(detailAudit.metadata, { team: 3, recentPayments: 2 });

      // Suspended business shows its standing and the suspendedBy actor.
      const detailBResponse = await staff.request(
        `/v1/admin/businesses/${tenantBObjectId.toString()}`,
      );
      assert.equal(detailBResponse.status, 200);
      const detailB = detailBResponse.json.body;
      assert.equal(detailB.business.status, "suspended");
      assert.equal(detailB.business.suspendedReason, "Fraud review");
      assert.equal(typeof detailB.business.suspendedAt, "string");
      assert.deepEqual(detailB.business.suspendedBy, {
        id: staff.userId,
        name: "Test Staff",
      });
      assert.equal(detailB.business.lostChargebackCount, 2);
      assert.equal(detailB.business.aiEnabled, true);
      assert.equal(detailB.subscription.status, "past_due");
      assert.equal(detailB.owner.name, "Chidi (Phones)");

      // Missing and malformed ids return 404/400 and write no audit row.
      const businessViewedBeforeInvalid = await AuditLog.countDocuments({
        action: "admin_business_viewed",
      });
      const missingDetail = await staff.request(
        `/v1/admin/businesses/${new Types.ObjectId().toString()}`,
      );
      assert.equal(missingDetail.status, 404);
      assert.equal(missingDetail.json.message, "Business not found.");
      const malformedDetail = await staff.request(
        "/v1/admin/businesses/not-an-object-id",
      );
      assert.equal(malformedDetail.status, 400);
      assert.equal(
        await AuditLog.countDocuments({ action: "admin_business_viewed" }),
        businessViewedBeforeInvalid,
      );

      // --- Audit endpoint: per-business and platform ----------------------
      const tenantAuditResponse = await staff.request(
        `/v1/admin/audit?tenantId=${tenantAId.toString()}&action=product_created`,
      );
      assert.equal(tenantAuditResponse.status, 200);
      assertNoStore(tenantAuditResponse, "tenant audit");
      const tenantAudit = tenantAuditResponse.json.body;
      assert.equal(tenantAudit.page, 1);
      assert.equal(tenantAudit.limit, 20);
      assert.ok(tenantAudit.total >= 1);
      assert.ok(tenantAudit.items.length >= 1);
      for (const item of tenantAudit.items) {
        assert.equal(item.action, "product_created");
        assert.deepEqual(item.tenant, {
          id: tenantAId.toString(),
          name: "Ada's Fabrics",
        });
      }
      const tenantAuditRow = await AuditLog.findOne({
        actorId: staffObjectId,
        action: "admin_tenant_audit_viewed",
        tenantId: tenantAId,
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(tenantAuditRow);
      assert.equal(tenantAuditRow.targetType, "tenant");
      assert.equal(tenantAuditRow.targetId, tenantAId.toString());
      assert.equal(
        tenantAuditRow.summary,
        "Viewed the activity trail of Ada's Fabrics",
      );
      assert.deepEqual(tenantAuditRow.metadata, {
        rows: tenantAudit.items.length,
        total: tenantAudit.total,
      });

      const missingTenantAudit = await staff.request(
        `/v1/admin/audit?tenantId=${new Types.ObjectId().toString()}`,
      );
      assert.equal(missingTenantAudit.status, 404);
      assert.equal(missingTenantAudit.json.message, "Business not found.");
      assert.equal(
        (await staff.request("/v1/admin/audit?tenantId=bad")).status,
        400,
      );
      assert.equal(
        (
          await staff.request(
            "/v1/admin/audit?from=2026-03-10T00%3A00%3A00.000Z&to=2026-03-01T00%3A00%3A00.000Z",
          )
        ).status,
        400,
      );

      // Platform audit: unfiltered read includes tenant rows with summaries
      // and platform rows with tenant null; its own row is written after the
      // query so total equals the pre-request row count.
      const auditCountBefore = await AuditLog.countDocuments({});
      const platformAuditResponse = await staff.request(
        "/v1/admin/audit?limit=100",
      );
      assert.equal(platformAuditResponse.status, 200);
      const platformAudit = platformAuditResponse.json.body;
      assert.equal(platformAudit.total, auditCountBefore);
      assert.equal(platformAudit.items.length, auditCountBefore);
      const platformTenantRow = platformAudit.items.find(
        (item: any) =>
          item.action === "product_created" &&
          item.tenant?.id === tenantAId.toString(),
      );
      assert.ok(platformTenantRow);
      assert.equal(platformTenantRow.tenant.name, "Ada's Fabrics");
      const platformStaffRow = platformAudit.items.find(
        (item: any) => item.summary === "Listed every user account",
      );
      assert.ok(platformStaffRow);
      assert.equal(platformStaffRow.tenant, null);
      for (let index = 1; index < platformAudit.items.length; index += 1) {
        const previous = new Date(
          platformAudit.items[index - 1].createdAt,
        ).getTime();
        const current = new Date(platformAudit.items[index].createdAt).getTime();
        assert.ok(previous >= current, "platform audit must be newest first");
      }
      const platformAuditRow = await AuditLog.findOne({
        actorId: staffObjectId,
        action: "admin_platform_audit_viewed",
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(platformAuditRow);
      assert.equal(platformAuditRow.tenantId, null);
      assert.equal(platformAuditRow.targetType, "platform");
      assert.equal(
        platformAuditRow.summary,
        "Viewed the platform audit trail",
      );
      assert.deepEqual(platformAuditRow.metadata, {
        rows: platformAudit.items.length,
        total: platformAudit.total,
      });
      assert.equal(await AuditLog.countDocuments({}), auditCountBefore + 1);

      // Action/group filters, and the previous platform-audit row now shows.
      const filteredAudit = await staff.request(
        "/v1/admin/audit?action=admin_platform_audit_viewed",
      );
      assert.equal(filteredAudit.status, 200);
      assert.equal(filteredAudit.json.body.total, 1);
      assert.equal(
        filteredAudit.json.body.items[0].action,
        "admin_platform_audit_viewed",
      );
      assert.equal(filteredAudit.json.body.items[0].tenant, null);
      const groupedAudit = await staff.request(
        "/v1/admin/audit?group=platform&limit=100",
      );
      assert.equal(groupedAudit.status, 200);
      for (const item of groupedAudit.json.body.items) {
        assert.ok(
          [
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
          ].includes(item.action),
        );
      }

      // --- Webhook events -------------------------------------------------
      const eventsResponse = await staff.request(
        "/v1/admin/webhook-events?limit=2",
      );
      assert.equal(eventsResponse.status, 200);
      assertNoStore(eventsResponse, "webhook events");
      const eventsPage1 = eventsResponse.json.body;
      assert.equal(eventsPage1.total, 4);
      assert.equal(eventsPage1.page, 1);
      assert.equal(eventsPage1.limit, 2);
      assert.deepEqual(
        eventsPage1.items.map((item: any) => item.reference),
        ["REF-A-1", "REF-A-2"],
      );
      for (const item of eventsPage1.items) {
        assert.deepEqual(Object.keys(item).sort(), [
          "createdAt",
          "eventType",
          "id",
          "outcome",
          "provider",
          "reference",
          "tenant",
        ]);
        assert.equal(item.provider, "paystack");
        assert.equal(item.eventType, "charge.success");
        assert.deepEqual(item.tenant, {
          id: tenantAId.toString(),
          name: "Ada's Fabrics",
        });
      }
      assert.equal(eventsPage1.items[0].outcome, "applied");
      assert.equal(eventsPage1.items[1].outcome, "error");

      const eventsPage2 = await staff.request(
        "/v1/admin/webhook-events?page=2&limit=2",
      );
      assert.equal(eventsPage2.status, 200);
      assert.deepEqual(
        eventsPage2.json.body.items.map((item: any) => item.reference),
        ["REF-M", "REF-OLD"],
      );
      assert.equal(eventsPage2.json.body.items[0].tenant, null);
      assert.equal(eventsPage2.json.body.items[0].outcome, "mismatch");

      const outcomeFilter = await staff.request(
        "/v1/admin/webhook-events?outcome=mismatch",
      );
      assert.equal(outcomeFilter.status, 200);
      assert.deepEqual(
        outcomeFilter.json.body.items.map((item: any) => item.reference),
        ["REF-M"],
      );
      assert.equal(outcomeFilter.json.body.total, 1);

      const typeFilter = await staff.request(
        "/v1/admin/webhook-events?eventType=charge.success",
      );
      assert.equal(typeFilter.json.body.total, 4);
      const typeMiss = await staff.request(
        "/v1/admin/webhook-events?eventType=does.not.exist",
      );
      assert.equal(typeMiss.json.body.total, 0);
      assert.deepEqual(typeMiss.json.body.items, []);

      const tenantFilter = await staff.request(
        `/v1/admin/webhook-events?tenantId=${tenantAId.toString()}`,
      );
      assert.equal(tenantFilter.status, 200);
      assert.equal(tenantFilter.json.body.total, 2);
      for (const item of tenantFilter.json.body.items) {
        assert.deepEqual(item.tenant, {
          id: tenantAId.toString(),
          name: "Ada's Fabrics",
        });
      }
      const tenantMiss = await staff.request(
        `/v1/admin/webhook-events?tenantId=${tenantBObjectId.toString()}`,
      );
      assert.equal(tenantMiss.json.body.total, 0);

      const referenceFilter = await staff.request(
        "/v1/admin/webhook-events?reference=REF-M",
      );
      assert.equal(referenceFilter.status, 200);
      assert.equal(referenceFilter.json.body.total, 1);
      assert.equal(referenceFilter.json.body.items[0].tenant, null);

      const fromIso = new Date(webhookSecond.getTime() - 1000).toISOString();
      const toIso = new Date(webhookSecond.getTime() + 1000).toISOString();
      const rangeFilter = await staff.request(
        `/v1/admin/webhook-events?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
      );
      assert.equal(rangeFilter.status, 200);
      assert.deepEqual(
        rangeFilter.json.body.items.map((item: any) => item.reference),
        ["REF-A-2"],
      );
      assert.equal(
        (
          await staff.request(
            `/v1/admin/webhook-events?from=${encodeURIComponent(toIso)}&to=${encodeURIComponent(fromIso)}`,
          )
        ).status,
        400,
      );
      assert.equal(
        (await staff.request("/v1/admin/webhook-events?tenantId=bad")).status,
        400,
      );

      // Filtered request audit metadata: reference value never stored.
      const filteredEvents = await staff.request(
        `/v1/admin/webhook-events?tenantId=${tenantAId.toString()}&outcome=error&eventType=charge.success&reference=REF-A-2&from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
      );
      assert.equal(filteredEvents.status, 200);
      assert.equal(filteredEvents.json.body.total, 1);
      const filteredEventsAudit = await AuditLog.findOne({
        actorId: staffObjectId,
        action: "admin_webhook_events_viewed",
        tenantId: tenantAId,
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(filteredEventsAudit);
      assert.equal(filteredEventsAudit.targetType, "tenant");
      assert.equal(filteredEventsAudit.targetId, tenantAId.toString());
      assert.equal(
        filteredEventsAudit.summary,
        "Viewed webhook delivery events",
      );
      assert.deepEqual(filteredEventsAudit.metadata, {
        rows: 1,
        total: 1,
        outcome: "error",
        eventType: "charge.success",
        hasReference: true,
        hasRange: true,
      });
      assert.equal(
        JSON.stringify(filteredEventsAudit).includes("REF-A-2"),
        false,
      );

      // Platform webhook request audit row has tenantId null.
      await staff.request("/v1/admin/webhook-events?reference=REF-M");
      const platformEventsAudit = await AuditLog.findOne({
        actorId: staffObjectId,
        action: "admin_webhook_events_viewed",
        tenantId: null,
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(platformEventsAudit);
      assert.equal(platformEventsAudit.targetType, "platform");
      assert.equal(platformEventsAudit.targetId, undefined);
      assert.deepEqual(platformEventsAudit.metadata, {
        rows: 1,
        total: 1,
        hasReference: true,
        hasRange: false,
      });
      assert.equal(
        JSON.stringify(platformEventsAudit).includes("REF-M"),
        false,
      );

      // --- Operations -----------------------------------------------------
      const operationsResponse = await staff.request("/v1/admin/operations");
      assert.equal(operationsResponse.status, 200);
      assertNoStore(operationsResponse, "operations");
      const operations = operationsResponse.json.body;
      assert.equal(typeof operations.generatedAt, "string");
      assert.deepEqual(
        Object.keys(operations.integrations).sort(),
        [
          "brevo",
          "cloudinary",
          "googleOAuth",
          "paystack",
          "paystackPlans",
          "posthog",
          "qstash",
          "sentry",
          "upstashRedis",
          "upstashVector",
        ],
      );
      for (const value of Object.values(operations.integrations)) {
        assert.equal(typeof value, "boolean");
      }
      assert.deepEqual(
        operations.crons.map((cron: any) => cron.job),
        [...CRON_JOBS],
      );
      for (const cron of operations.crons) {
        assert.equal(cron.label, CRON_LABELS[cron.job as keyof typeof CRON_LABELS]);
        assert.equal(cron.stale, false);
        assert.equal(cron.status, "ok");
      }
      assert.deepEqual(operations.email.counts, {
        queued: 1,
        sending: 0,
        retryingFailed: 0,
        deadFailed: 1,
      });
      assert.equal(operations.email.recentFailures.length, 1);
      assert.equal(
        operations.webhooks.total,
        3,
      );
      assert.equal(operations.webhooks.recentEvents.length, 4);
      assert.equal(operations.webhooks.recentEvents[0].reference, "REF-A-1");

      const serializedOperations = JSON.stringify(operations);
      if (env.PAYSTACK_SECRET_KEY) {
        assert.equal(
          serializedOperations.includes(env.PAYSTACK_SECRET_KEY),
          false,
        );
      }
      if (env.BREVO_API_KEY) {
        assert.equal(serializedOperations.includes(env.BREVO_API_KEY), false);
      }
      for (const forbidden of [
        "dead@example.com",
        "Dead mail",
        "<p>Dead</p>",
      ]) {
        assert.equal(
          serializedOperations.includes(forbidden),
          false,
          `operations leaked ${forbidden}`,
        );
      }

      const operationsAudit = await AuditLog.findOne({
        actorId: staffObjectId,
        action: "admin_operations_viewed",
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      assert.ok(operationsAudit);
      assert.equal(operationsAudit.tenantId, null);
      assert.equal(operationsAudit.targetType, "platform");
      assert.equal(operationsAudit.summary, "Viewed operations health");
      assert.deepEqual(operationsAudit.metadata, { jobs: 5 });

      // Every admin read above wrote exactly one audit row per request.
      const expectedCounts: Array<[string, number]> = [
        ["admin_overview_viewed", 2],
        ["admin_businesses_listed", 11],
        ["admin_business_viewed", 2],
        ["admin_tenant_audit_viewed", 1],
        ["admin_platform_audit_viewed", 3],
        ["admin_webhook_events_viewed", 11],
        ["admin_operations_viewed", 1],
      ];
      for (const [action, count] of expectedCounts) {
        assert.equal(
          await AuditLog.countDocuments({
            actorId: staffObjectId,
            action,
          }),
          count,
          `${action} should have ${count} row(s)`,
        );
      }
      // Staff actor's admin views never leak search/reference/search text.
      const allAdminRows = await AuditLog.find({
        actorId: staffObjectId,
        action: { $in: expectedCounts.map(([action]) => action) },
      }).lean();
      const serializedAdminRows = JSON.stringify(allAdminRows);
      for (const forbidden of [
        "REF-A-2",
        "REF-M",
        "Chidi (Phones",
        "bola@example.com",
        "SUB_SECRET_CODE_A",
      ]) {
        assert.equal(serializedAdminRows.includes(forbidden), false);
      }
    });
  } finally {
    await db.close();
  }
});
