import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

test("subscription activation commits payment, subscription and onboarding together, and webhook replays are harmless", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { processProviderPaymentEvent },
      { paystackProvider },
      { default: subscriptionModel },
      { default: subscriptionPaymentModel },
      { default: authUserModel },
      { default: notificationModel },
      fixtures,
    ] = await Promise.all([
      import("../services/subscription.service.js"),
      import("../services/paystack.provider.js"),
      import("../models/subscription.model.js"),
      import("../models/subscription-payment.model.js"),
      import("../models/auth-user.model.js"),
      import("../models/notification.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    const reference = `SUB-${new Types.ObjectId().toString()}`;
    const paidAt = new Date("2026-01-31T10:00:00.000Z");

    await subscriptionPaymentModel.create({
      tenant: tenant._id,
      user: owner._id,
      planId: "monthly",
      provider: "paystack",
      reference,
      amount: 500_000,
      currency: "NGN",
      status: "pending",
    });

    const event = {
      type: "payment.succeeded" as const,
      reference,
      amount: 500_000,
      currency: "NGN",
      paidAt,
      subscriptionCode: "SUB-CODE-1",
      customerCode: "CUS-CODE-1",
      customerEmail: owner.email,
    };

    await processProviderPaymentEvent(event, paystackProvider);

    const [payment, subscription, freshOwner, notifications] = await Promise.all([
      subscriptionPaymentModel.findOne({ reference }).lean(),
      subscriptionModel.findOne({ tenant: tenant._id }).lean(),
      authUserModel.findById(owner._id).lean(),
      notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "subscription_payment",
      }),
    ]);
    assert.equal(payment?.status, "succeeded");
    assert.ok(payment?.paidAt);
    // 2026-01-31 + 1 month clamps to the last day of February.
    assert.equal(
      payment?.periodEnd?.toISOString(),
      "2026-02-28T10:00:00.000Z",
    );
    assert.equal(subscription?.status, "active");
    assert.equal(subscription?.planId, "monthly");
    assert.equal(subscription?.providerSubscriptionCode, "SUB-CODE-1");
    assert.equal(subscription?.providerCustomerCode, "CUS-CODE-1");
    assert.equal(subscription?.lastPaymentReference, reference);
    assert.equal(
      subscription?.currentPeriodEnd?.toISOString(),
      "2026-02-28T10:00:00.000Z",
    );
    assert.equal(freshOwner?.isOnboarded, true);
    assert.equal(notifications, 1);

    // Replaying the webhook changes nothing and sends no second notification.
    await processProviderPaymentEvent(event, paystackProvider);
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "subscription_payment",
      }),
      1,
    );
    assert.equal(
      await subscriptionPaymentModel.countDocuments({ reference }),
      1,
    );
    await processProviderPaymentEvent(event, paystackProvider);
    const afterReplay = await subscriptionModel
      .findOne({ tenant: tenant._id })
      .lean();
    assert.equal(
      afterReplay?.currentPeriodEnd?.toISOString(),
      "2026-02-28T10:00:00.000Z",
    );

    // Wrong amount: the pending checkout is marked failed and nothing activates.
    const mismatchReference = `SUB-${new Types.ObjectId().toString()}`;
    await subscriptionPaymentModel.create({
      tenant: tenant._id,
      user: owner._id,
      planId: "six-months",
      provider: "paystack",
      reference: mismatchReference,
      amount: 2_700_000,
      currency: "NGN",
      status: "pending",
    });
    await processProviderPaymentEvent(
      {
        type: "payment.succeeded",
        reference: mismatchReference,
        amount: 1_000_000,
        currency: "NGN",
        paidAt: new Date("2026-02-01T10:00:00.000Z"),
        customerEmail: owner.email,
      },
      paystackProvider,
    );
    const failed = await subscriptionPaymentModel
      .findOne({ reference: mismatchReference })
      .lean();
    assert.equal(failed?.status, "failed");
    const unchanged = await subscriptionModel
      .findOne({ tenant: tenant._id })
      .lean();
    assert.equal(unchanged?.planId, "monthly");
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "subscription_payment",
      }),
      1,
    );

    // Payer email mismatch: also marks the pending checkout failed.
    const wrongEmailReference = `SUB-${new Types.ObjectId().toString()}`;
    await subscriptionPaymentModel.create({
      tenant: tenant._id,
      user: owner._id,
      planId: "monthly",
      provider: "paystack",
      reference: wrongEmailReference,
      amount: 500_000,
      currency: "NGN",
      status: "pending",
    });
    await processProviderPaymentEvent(
      {
        type: "payment.succeeded",
        reference: wrongEmailReference,
        amount: 500_000,
        currency: "NGN",
        paidAt: new Date("2026-02-02T10:00:00.000Z"),
        customerEmail: "someone-else@example.com",
      },
      paystackProvider,
    );
    const wrongEmail = await subscriptionPaymentModel
      .findOne({ reference: wrongEmailReference })
      .lean();
    assert.equal(wrongEmail?.status, "failed");

    // Renewal: no local checkout row exists yet, and two webhook deliveries
    // race to create it. Only one row and one notification appear.
    const renewalReference = `SUB-${new Types.ObjectId().toString()}`;
    const renewalEvent = {
      type: "payment.succeeded" as const,
      reference: renewalReference,
      amount: 500_000,
      currency: "NGN",
      paidAt: new Date("2026-02-25T10:00:00.000Z"),
      nextPaymentAt: new Date("2026-03-25T10:00:00.000Z"),
      subscriptionCode: "SUB-CODE-1",
      customerCode: "CUS-CODE-1",
      customerEmail: owner.email,
    };
    await Promise.all([
      processProviderPaymentEvent(renewalEvent, paystackProvider),
      processProviderPaymentEvent(renewalEvent, paystackProvider),
    ]);
    await processProviderPaymentEvent(renewalEvent, paystackProvider);

    const renewal = await subscriptionPaymentModel
      .findOne({ reference: renewalReference })
      .lean();
    assert.equal(renewal?.status, "succeeded");
    assert.equal(renewal?.planId, "monthly");
    assert.equal(renewal?.user?.toString(), owner._id.toString());
    assert.equal(
      renewal?.periodEnd?.toISOString(),
      "2026-03-25T10:00:00.000Z",
    );
    assert.equal(
      await subscriptionPaymentModel.countDocuments({
        reference: renewalReference,
      }),
      1,
    );
    const renewed = await subscriptionModel
      .findOne({ tenant: tenant._id })
      .lean();
    assert.equal(renewed?.status, "active");
    assert.equal(
      renewed?.currentPeriodEnd?.toISOString(),
      "2026-03-25T10:00:00.000Z",
    );
    // Renewal activation notifies the owner once (despite concurrent deliveries
    // and the replay above), alongside the earlier activation notification.
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "subscription_payment",
      }),
      2,
    );
    const renewalNotice = await notificationModel
      .findOne({
        tenantId: tenant._id,
        dedupeKey: `subscription_payment:${renewalReference}`,
      })
      .lean();
    assert.ok(renewalNotice);
    assert.equal(renewalNotice.audience, "owner");
    assert.equal(renewalNotice.message, "NGN 5,000.00 · Monthly");

    // A renewal with the wrong amount is rejected without creating a payment.
    const badRenewalReference = `SUB-${new Types.ObjectId().toString()}`;
    await processProviderPaymentEvent(
      {
        type: "payment.succeeded",
        reference: badRenewalReference,
        amount: 400_000,
        currency: "NGN",
        paidAt: new Date("2026-03-25T10:00:00.000Z"),
        subscriptionCode: "SUB-CODE-1",
        customerEmail: owner.email,
      },
      paystackProvider,
    );
    assert.equal(
      await subscriptionPaymentModel.countDocuments({
        reference: badRenewalReference,
      }),
      0,
    );
    const stillRenewed = await subscriptionModel
      .findOne({ tenant: tenant._id })
      .lean();
    assert.equal(
      stillRenewed?.currentPeriodEnd?.toISOString(),
      "2026-03-25T10:00:00.000Z",
    );
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "subscription_payment",
      }),
      2,
    );
  } finally {
    await db.close();
  }
});

test("a subscription event for another tenant never touches this tenant's rows", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { processProviderPaymentEvent },
      { paystackProvider },
      { default: subscriptionModel },
      { default: subscriptionPaymentModel },
      fixtures,
    ] = await Promise.all([
      import("../services/subscription.service.js"),
      import("../services/paystack.provider.js"),
      import("../models/subscription.model.js"),
      import("../models/subscription-payment.model.js"),
      import("./fixtures.js"),
    ]);

    const ownerA = await fixtures.makeUser();
    const ownerB = await fixtures.makeUser();
    const tenantA = await fixtures.makeTenant({ owner: ownerA._id });
    const tenantB = await fixtures.makeTenant({ owner: ownerB._id });
    const reference = `SUB-${new Types.ObjectId().toString()}`;
    await subscriptionPaymentModel.create({
      tenant: tenantA._id,
      user: ownerA._id,
      planId: "monthly",
      provider: "paystack",
      reference,
      amount: 500_000,
      currency: "NGN",
      status: "pending",
    });

    await processProviderPaymentEvent(
      {
        type: "payment.succeeded",
        reference,
        amount: 500_000,
        currency: "NGN",
        paidAt: new Date(),
        customerEmail: ownerA.email,
      },
      paystackProvider,
    );

    assert.ok(await subscriptionModel.findOne({ tenant: tenantA._id }).lean());
    assert.equal(
      await subscriptionModel.findOne({ tenant: tenantB._id }).lean(),
      null,
    );
    assert.equal(
      await subscriptionPaymentModel.countDocuments({ tenant: tenantB._id }),
      0,
    );
  } finally {
    await db.close();
  }
});

test("subscription cancellation stops renewal, records cancellation, and can be resumed", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      {
        getTenantSubscription,
        cancelTenantSubscriptionService,
        resumeTenantSubscriptionService,
      },
      { paystackProvider },
      { default: subscriptionModel },
      fixtures,
    ] = await Promise.all([
      import("../services/subscription.service.js"),
      import("../services/paystack.provider.js"),
      import("../models/subscription.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    const periodEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    await subscriptionModel.create({
      tenant: tenant._id,
      provider: "paystack",
      planId: "monthly",
      status: "active",
      providerSubscriptionCode: "SUB-CANCEL-1",
      currentPeriodEnd: periodEnd,
      willRenew: true,
    });

    const originalDisable = paystackProvider.disableSubscription;
    const originalEnable = paystackProvider.enableSubscription;
    const calls: string[] = [];
    try {
      // A provider failure must leave the local subscription untouched.
      paystackProvider.disableSubscription = async (code) => {
        calls.push(`disable:${code}`);
        throw new Error("paystack unavailable");
      };
      const failedCancel = await cancelTenantSubscriptionService(
        tenant._id.toString(),
      );
      assert.equal(failedCancel.success, false);
      if (!failedCancel.success) assert.equal(failedCancel.status, 502);
      let row = await subscriptionModel
        .findOne({ tenant: tenant._id })
        .lean();
      assert.equal(row?.status, "active");
      assert.equal(row?.willRenew, true);
      assert.equal(row?.cancelledAt, undefined);

      paystackProvider.disableSubscription = async (code) => {
        calls.push(`disable:${code}`);
      };
      const cancelled = await cancelTenantSubscriptionService(
        tenant._id.toString(),
      );
      assert.equal(cancelled.success, true);
      if (cancelled.success) {
        assert.equal(cancelled.accessUntil?.toISOString(), periodEnd.toISOString());
      }
      row = await subscriptionModel.findOne({ tenant: tenant._id }).lean();
      assert.equal(row?.status, "non_renewing");
      assert.equal(row?.willRenew, false);
      assert.ok(row?.cancelledAt);
      const current = await getTenantSubscription(tenant._id.toString());
      assert.ok(current.cancelledAt);

      // Cancelling twice is a no-op and makes no extra provider call.
      const alreadyCancelled = await cancelTenantSubscriptionService(
        tenant._id.toString(),
      );
      assert.equal(alreadyCancelled.success, true);
      if (alreadyCancelled.success) {
        assert.equal(alreadyCancelled.message, "Renewal is already stopped.");
      }
      assert.deepEqual(calls, [
        "disable:SUB-CANCEL-1",
        "disable:SUB-CANCEL-1",
      ]);

      // Resume is refused when Paystack cannot re-enable the subscription.
      paystackProvider.enableSubscription = async () => {
        throw new Error("paystack unavailable");
      };
      const failedResume = await resumeTenantSubscriptionService(
        tenant._id.toString(),
      );
      assert.equal(failedResume.success, false);
      if (!failedResume.success) assert.equal(failedResume.status, 502);
      row = await subscriptionModel.findOne({ tenant: tenant._id }).lean();
      assert.equal(row?.status, "non_renewing");
      assert.equal(row?.willRenew, false);

      paystackProvider.enableSubscription = async (code) => {
        calls.push(`enable:${code}`);
      };
      const resumed = await resumeTenantSubscriptionService(
        tenant._id.toString(),
      );
      assert.equal(resumed.success, true);
      row = await subscriptionModel.findOne({ tenant: tenant._id }).lean();
      assert.equal(row?.status, "active");
      assert.equal(row?.willRenew, true);
      assert.equal(row?.cancelledAt, undefined);
      assert.equal(calls.at(-1), "enable:SUB-CANCEL-1");

      const resumeActive = await resumeTenantSubscriptionService(
        tenant._id.toString(),
      );
      assert.equal(resumeActive.success, false);
      if (!resumeActive.success) assert.equal(resumeActive.status, 400);
    } finally {
      paystackProvider.disableSubscription = originalDisable;
      paystackProvider.enableSubscription = originalEnable;
    }
  } finally {
    await db.close();
  }
});

test("card update link is only offered for active or past-due plans and surfaces provider failures", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      {
        getTenantSubscription,
        createSubscriptionCardLinkService,
      },
      { paystackProvider },
      { default: subscriptionModel },
      fixtures,
    ] = await Promise.all([
      import("../services/subscription.service.js"),
      import("../services/paystack.provider.js"),
      import("../models/subscription.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    const periodEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    await subscriptionModel.create({
      tenant: tenant._id,
      provider: "paystack",
      planId: "monthly",
      status: "active",
      providerSubscriptionCode: "SUB-CARD-1",
      currentPeriodEnd: periodEnd,
      willRenew: true,
    });

    const originalManageLink = paystackProvider.getSubscriptionManageLink;
    const calls: string[] = [];
    try {
      paystackProvider.getSubscriptionManageLink = async (code) => {
        calls.push(code);
        return "https://paystack.com/manage/subscriptions/SUB-CARD-1";
      };

      const current = await getTenantSubscription(tenant._id.toString());
      assert.equal(current.canUpdateCard, true);
      const linked = await createSubscriptionCardLinkService(
        tenant._id.toString(),
      );
      assert.equal(linked.success, true);
      if (linked.success) {
        assert.equal(
          linked.url,
          "https://paystack.com/manage/subscriptions/SUB-CARD-1",
        );
      }
      assert.deepEqual(calls, ["SUB-CARD-1"]);

      // Past due keeps the card-update path open so the owner can recover.
      await subscriptionModel.updateOne(
        { tenant: tenant._id },
        { $set: { status: "past_due" } },
      );
      const pastDue = await getTenantSubscription(tenant._id.toString());
      assert.equal(pastDue.status, "past_due");
      assert.equal(pastDue.canUpdateCard, true);
      assert.equal(
        (await createSubscriptionCardLinkService(tenant._id.toString()))
          .success,
        true,
      );

      paystackProvider.getSubscriptionManageLink = async () => {
        throw new Error("paystack unavailable");
      };
      const failed = await createSubscriptionCardLinkService(
        tenant._id.toString(),
      );
      assert.equal(failed.success, false);
      if (!failed.success) assert.equal(failed.status, 502);

      paystackProvider.getSubscriptionManageLink = async (code) => {
        calls.push(code);
        return "https://paystack.com/manage/subscriptions/SUB-CARD-1";
      };

      // Cancelled renewals must resume first; the manage link is not offered.
      await subscriptionModel.updateOne(
        { tenant: tenant._id },
        { $set: { status: "non_renewing", willRenew: false } },
      );
      assert.equal(
        (await getTenantSubscription(tenant._id.toString())).canUpdateCard,
        false,
      );
      const nonRenewing = await createSubscriptionCardLinkService(
        tenant._id.toString(),
      );
      assert.equal(nonRenewing.success, false);
      if (!nonRenewing.success) {
        assert.equal(nonRenewing.status, 400);
        assert.match(nonRenewing.message, /resume renewal/i);
      }

      // A plan whose period already ended is lazily expired and refused.
      await subscriptionModel.updateOne(
        { tenant: tenant._id },
        {
          $set: {
            status: "active",
            willRenew: true,
            currentPeriodEnd: new Date(Date.now() - 60_000),
          },
        },
      );
      const ended = await createSubscriptionCardLinkService(
        tenant._id.toString(),
      );
      assert.equal(ended.success, false);
      if (!ended.success) assert.equal(ended.status, 400);
      const row = await subscriptionModel.findOne({ tenant: tenant._id }).lean();
      assert.equal(row?.status, "expired");
      assert.equal(
        (await getTenantSubscription(tenant._id.toString())).canUpdateCard,
        false,
      );
    } finally {
      paystackProvider.getSubscriptionManageLink = originalManageLink;
    }

    // A trial has no saved card, so there is nothing to update.
    const trialOwner = await fixtures.makeUser();
    const trialTenant = await fixtures.makeTenant({ owner: trialOwner._id });
    await subscriptionModel.create({
      tenant: trialTenant._id,
      provider: "paystack",
      planId: "monthly",
      status: "trialing",
      trialStartedAt: new Date(),
      trialEndsAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      willRenew: false,
    });
    const trialCurrent = await getTenantSubscription(
      trialTenant._id.toString(),
    );
    assert.equal(trialCurrent.canUpdateCard, false);
    const trialLink = await createSubscriptionCardLinkService(
      trialTenant._id.toString(),
    );
    assert.equal(trialLink.success, false);
    if (!trialLink.success) assert.equal(trialLink.status, 400);
  } finally {
    await db.close();
  }
});

test("cancelling a trial records cancelledAt, and paying afterwards clears it", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      {
        getTenantSubscription,
        cancelTenantSubscriptionService,
        resumeTenantSubscriptionService,
        processProviderPaymentEvent,
      },
      { paystackProvider },
      { default: subscriptionModel },
      { default: subscriptionPaymentModel },
      fixtures,
    ] = await Promise.all([
      import("../services/subscription.service.js"),
      import("../services/paystack.provider.js"),
      import("../models/subscription.model.js"),
      import("../models/subscription-payment.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    const trialEndsAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
    await subscriptionModel.create({
      tenant: tenant._id,
      provider: "paystack",
      planId: "monthly",
      status: "trialing",
      trialStartedAt: new Date(),
      trialEndsAt,
      willRenew: false,
    });

    const cancelled = await cancelTenantSubscriptionService(
      tenant._id.toString(),
    );
    assert.equal(cancelled.success, true);
    if (cancelled.success) {
      assert.equal(cancelled.accessUntil?.toISOString(), trialEndsAt.toISOString());
    }
    let row = await subscriptionModel.findOne({ tenant: tenant._id }).lean();
    assert.equal(row?.status, "trialing");
    assert.ok(row?.cancelledAt);
    assert.ok((await getTenantSubscription(tenant._id.toString())).cancelledAt);

    const again = await cancelTenantSubscriptionService(tenant._id.toString());
    assert.equal(again.success, true);
    if (again.success) {
      assert.match(again.message, /already stopped/i);
    }

    const resume = await resumeTenantSubscriptionService(
      tenant._id.toString(),
    );
    assert.equal(resume.success, false);
    if (!resume.success) {
      assert.equal(resume.status, 400);
      assert.match(resume.message, /free trials/i);
    }

    // Paying for a plan during the cancelled trial restores an active renewal.
    const reference = `SUB-${new Types.ObjectId().toString()}`;
    await subscriptionPaymentModel.create({
      tenant: tenant._id,
      user: owner._id,
      planId: "monthly",
      provider: "paystack",
      reference,
      amount: 500_000,
      currency: "NGN",
      status: "pending",
    });
    await processProviderPaymentEvent(
      {
        type: "payment.succeeded",
        reference,
        amount: 500_000,
        currency: "NGN",
        paidAt: new Date(),
        subscriptionCode: "SUB-TRIAL-PAY-1",
        customerEmail: owner.email,
      },
      paystackProvider,
    );
    row = await subscriptionModel.findOne({ tenant: tenant._id }).lean();
    assert.equal(row?.status, "active");
    assert.equal(row?.willRenew, true);
    assert.equal(row?.cancelledAt, undefined);
  } finally {
    await db.close();
  }
});

test("subscription.create stores the code while the business is still on trial", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { processProviderPaymentEvent },
      { paystackProvider },
      { default: subscriptionModel },
      { default: memberModel },
      fixtures,
    ] = await Promise.all([
      import("../services/subscription.service.js"),
      import("../services/paystack.provider.js"),
      import("../models/subscription.model.js"),
      import("../models/member.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    await memberModel.create({
      userId: owner._id,
      organizationId: tenant._id,
      role: "owner",
    });
    await subscriptionModel.create({
      tenant: tenant._id,
      provider: "paystack",
      planId: "monthly",
      status: "trialing",
      trialStartedAt: new Date(),
      trialEndsAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      willRenew: false,
    });

    await processProviderPaymentEvent(
      {
        type: "subscription.created",
        subscriptionCode: "SUB-IR6-CODE",
        customerCode: "CUS-IR6",
        customerEmail: owner.email,
        nextPaymentAt: new Date("2027-01-23T11:14:00.000Z"),
      },
      paystackProvider,
    );

    const row = await subscriptionModel.findOne({ tenant: tenant._id }).lean();
    assert.equal(row?.status, "trialing");
    assert.equal(row?.providerSubscriptionCode, "SUB-IR6-CODE");
    assert.equal(row?.providerCustomerCode, "CUS-IR6");
    assert.equal(row?.currentPeriodEnd, undefined);
  } finally {
    await db.close();
  }
});

test("a Paystack renewal applies even when the stored subscription code is missing", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { processProviderPaymentEvent },
      { paystackProvider },
      { default: subscriptionModel },
      { default: subscriptionPaymentModel },
      { default: notificationModel },
      fixtures,
    ] = await Promise.all([
      import("../services/subscription.service.js"),
      import("../services/paystack.provider.js"),
      import("../models/subscription.model.js"),
      import("../models/subscription-payment.model.js"),
      import("../models/notification.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    await subscriptionModel.create({
      tenant: tenant._id,
      provider: "paystack",
      planId: "monthly",
      status: "expired",
      providerCustomerCode: "CUS-RENEW-1",
      currentPeriodEnd: new Date("2026-12-23T11:14:01.000Z"),
      willRenew: true,
    });

    const event = {
      type: "payment.succeeded" as const,
      reference: "renewal-reference-1",
      amount: 500_000,
      currency: "NGN",
      paidAt: new Date("2026-12-23T11:15:44.000Z"),
      nextPaymentAt: new Date("2027-01-23T11:14:00.000Z"),
      subscriptionCode: "SUB-RENEW-1",
      customerCode: "CUS-RENEW-1",
      customerEmail: owner.email,
      planId: "monthly" as const,
    };

    await processProviderPaymentEvent(event, paystackProvider);
    await processProviderPaymentEvent(event, paystackProvider);

    const payment = await subscriptionPaymentModel
      .findOne({ reference: "renewal-reference-1" })
      .lean();
    assert.equal(payment?.status, "succeeded");
    assert.equal(payment?.tenant?.toString(), tenant._id.toString());
    assert.equal(payment?.periodEnd?.toISOString(), "2027-01-23T11:14:00.000Z");
    assert.equal(
      await subscriptionPaymentModel.countDocuments({
        reference: "renewal-reference-1",
      }),
      1,
    );

    const subscription = await subscriptionModel
      .findOne({ tenant: tenant._id })
      .lean();
    assert.equal(subscription?.status, "active");
    assert.equal(subscription?.providerSubscriptionCode, "SUB-RENEW-1");
    assert.equal(
      subscription?.currentPeriodEnd?.toISOString(),
      "2027-01-23T11:14:00.000Z",
    );
    assert.equal(
      subscription?.lastPaymentReference,
      "renewal-reference-1",
    );
    assert.equal(
      await notificationModel.countDocuments({
        tenantId: tenant._id,
        type: "subscription_payment",
        dedupeKey: "subscription_payment:renewal-reference-1",
      }),
      1,
    );
  } finally {
    await db.close();
  }
});

test("a renewal charge.success matches by customer and plan, and unrelated charges are ignored", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { processProviderPaymentEvent },
      { paystackProvider },
      { default: subscriptionModel },
      { default: subscriptionPaymentModel },
      fixtures,
    ] = await Promise.all([
      import("../services/subscription.service.js"),
      import("../services/paystack.provider.js"),
      import("../models/subscription.model.js"),
      import("../models/subscription-payment.model.js"),
      import("./fixtures.js"),
    ]);

    const owner = await fixtures.makeUser();
    const tenant = await fixtures.makeTenant({ owner: owner._id });
    await subscriptionModel.create({
      tenant: tenant._id,
      provider: "paystack",
      planId: "monthly",
      status: "expired",
      providerCustomerCode: "CUS-RENEW-2",
      currentPeriodEnd: new Date("2026-12-23T11:14:01.000Z"),
      willRenew: true,
    });

    // A trader invoice charge (no plan, no subscription code) must not be
    // mistaken for a subscription renewal even if the customer code matches.
    await processProviderPaymentEvent(
      {
        type: "payment.succeeded",
        reference: "INVPAY-unrelated-1",
        amount: 500_000,
        currency: "NGN",
        paidAt: new Date("2026-12-23T11:20:00.000Z"),
        customerCode: "CUS-RENEW-2",
        customerEmail: owner.email,
      },
      paystackProvider,
    );
    assert.equal(
      await subscriptionPaymentModel.countDocuments({
        reference: "INVPAY-unrelated-1",
      }),
      0,
    );
    let subscription = await subscriptionModel
      .findOne({ tenant: tenant._id })
      .lean();
    assert.equal(subscription?.status, "expired");

    // A renewal charge.success has no subscription code: the plan and customer
    // code saved at checkout identify the same subscription.
    await processProviderPaymentEvent(
      {
        type: "payment.succeeded",
        reference: "renewal-reference-2",
        amount: 500_000,
        currency: "NGN",
        paidAt: new Date("2026-12-23T11:25:00.000Z"),
        customerCode: "CUS-RENEW-2",
        customerEmail: owner.email,
        planId: "monthly",
      },
      paystackProvider,
    );

    const payment = await subscriptionPaymentModel
      .findOne({ reference: "renewal-reference-2" })
      .lean();
    assert.equal(payment?.status, "succeeded");
    assert.equal(payment?.tenant?.toString(), tenant._id.toString());
    subscription = await subscriptionModel
      .findOne({ tenant: tenant._id })
      .lean();
    assert.equal(subscription?.status, "active");
    assert.equal(
      subscription?.currentPeriodEnd?.toISOString(),
      "2027-01-23T11:25:00.000Z",
    );
  } finally {
    await db.close();
  }
});
