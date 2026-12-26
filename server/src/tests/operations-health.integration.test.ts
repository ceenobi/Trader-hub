import assert from "node:assert/strict";
import { Types } from "mongoose";
import { test } from "node:test";
import { connectTestDb } from "./test-db.js";

/**
 * Cron heartbeats are written best-effort by one shared wrapper, and the
 * operations health read aggregates local rows only: no provider calls, no
 * env values and no email payload fields.
 */
test("operations health: heartbeats record success/error and health reads stay minimal", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { default: CronHeartbeat },
      { default: EmailQueue },
      { WebhookEvent },
      { default: tenantModel },
      { runCronWithHeartbeat },
      {
        CRON_JOBS,
        CRON_LABELS,
        CRON_STALE_MINUTES,
        emptyWebhookOutcomeCounts,
      },
      { getOperationsHealth },
      { env },
    ] = await Promise.all([
      import("../models/cron-heartbeat.model.js"),
      import("../models/email.model.js"),
      import("../models/webhook-event.model.js"),
      import("../models/tenant.model.js"),
      import("../libs/cron-heartbeat.js"),
      import("../libs/admin-alerts.js"),
      import("../services/admin-operations.service.js"),
      import("../config/keys.js"),
    ]);

    // 1. The shared wrapper returns the job result unchanged, stores only
    // numeric summaries, and records thrown errors without stacks.
    const okValue = { processed: 5, queued: 2, tag: "not-numeric" };
    const returned = await runCronWithHeartbeat("email", async () => okValue);
    assert.equal(returned, okValue);

    let heartbeat = await CronHeartbeat.findOne({ job: "email" }).lean();
    assert.ok(heartbeat);
    assert.equal(heartbeat.status, "ok");
    assert.equal(typeof heartbeat.durationMs, "number");
    assert.ok(heartbeat.durationMs >= 0);
    assert.deepEqual(heartbeat.summary, { processed: 5, queued: 2 });
    assert.equal(heartbeat.error, undefined);

    const longMessage = "x".repeat(300);
    await assert.rejects(
      runCronWithHeartbeat("uploads", async () => {
        throw new Error(`${longMessage}\n  at secret/internal/stack`);
      }),
      /x{300}/,
    );
    heartbeat = await CronHeartbeat.findOne({ job: "uploads" }).lean();
    assert.ok(heartbeat);
    assert.equal(heartbeat.status, "error");
    assert.equal(heartbeat.error?.length, 200);
    assert.equal(heartbeat.error?.includes("secret/internal/stack"), false);

    // A later successful run clears the previous error.
    await runCronWithHeartbeat("uploads", async () => ({ uploaded: 1 }));
    heartbeat = await CronHeartbeat.findOne({ job: "uploads" }).lean();
    assert.equal(heartbeat?.status, "ok");
    assert.equal(heartbeat?.error, undefined);
    assert.deepEqual(heartbeat?.summary, { uploaded: 1 });

    // 2. Operations health derives everything from seeded local rows.
    const now = new Date("2026-03-10T12:00:00.000Z");
    const hoursAgo = (hours: number) =>
      new Date(now.getTime() - hours * 60 * 60 * 1000);
    const minutesAgo = (minutes: number) =>
      new Date(now.getTime() - minutes * 60 * 1000);

    const ownerId = new Types.ObjectId();
    const tenant = await tenantModel.create({
      _id: new Types.ObjectId(),
      name: "Health Test Shop",
      owner: ownerId,
    });

    // Fresh heartbeats for four jobs, one stale, one error, one missing.
    await CronHeartbeat.deleteMany({});
    await CronHeartbeat.collection.insertMany([
      {
        job: "email",
        status: "ok",
        ranAt: minutesAgo(5),
        durationMs: 120,
        summary: { sent: 3 },
      },
      {
        job: "uploads",
        status: "ok",
        ranAt: minutesAgo(CRON_STALE_MINUTES.uploads + 1),
        durationMs: 500,
      },
      {
        job: "low-stock",
        status: "ok",
        ranAt: minutesAgo(10),
        durationMs: 40,
      },
      {
        job: "notifications",
        status: "error",
        ranAt: minutesAgo(2),
        durationMs: 30,
        error: "boom",
      },
    ]);

    const emailPayloadFields = {
      to: "recipient-secret@example.com",
      subject: "Invoice 1042",
      html: "<p>Private body</p>",
      lastErrorStack: "secret stack trace",
    };
    await EmailQueue.collection.insertMany([
      {
        ...emailPayloadFields,
        status: "queued",
        retryCount: 0,
        maxRetries: 5,
        queuedAt: minutesAgo(30),
        createdAt: minutesAgo(30),
      },
      {
        ...emailPayloadFields,
        status: "sending",
        retryCount: 0,
        maxRetries: 5,
        queuedAt: minutesAgo(5),
        createdAt: minutesAgo(5),
      },
      {
        ...emailPayloadFields,
        status: "failed",
        retryCount: 1,
        maxRetries: 5,
        lastError: "e".repeat(300),
        failedAt: minutesAgo(10),
        queuedAt: minutesAgo(20),
        createdAt: minutesAgo(25),
      },
      {
        ...emailPayloadFields,
        status: "failed",
        retryCount: 5,
        maxRetries: 5,
        lastError: "dead failure",
        failedAt: minutesAgo(15),
        queuedAt: minutesAgo(40),
        createdAt: minutesAgo(45),
      },
    ]);

    await WebhookEvent.collection.insertMany([
      {
        provider: "paystack",
        eventType: "charge.success",
        reference: "REF-ERR",
        tenantId: tenant._id,
        outcome: "error",
        createdAt: hoursAgo(1),
      },
      {
        provider: "paystack",
        eventType: "charge.success",
        reference: "REF-MISMATCH",
        outcome: "mismatch",
        createdAt: hoursAgo(2),
      },
      {
        provider: "paystack",
        eventType: "charge.success",
        reference: "REF-OLD",
        outcome: "applied",
        createdAt: hoursAgo(30),
      },
    ]);

    const health = await getOperationsHealth(now);

    assert.equal(health.generatedAt, now);

    // Integrations are booleans only and never leak credential values.
    const integrationKeys = [
      "paystack",
      "paystackPlans",
      "brevo",
      "qstash",
      "upstashRedis",
      "upstashVector",
      "cloudinary",
      "googleOAuth",
      "posthog",
      "sentry",
    ];
    assert.deepEqual(Object.keys(health.integrations).sort(), integrationKeys.sort());
    for (const value of Object.values(health.integrations)) {
      assert.equal(typeof value, "boolean");
    }
    const serializedIntegrations = JSON.stringify(health.integrations);
    if (env.PAYSTACK_SECRET_KEY) {
      assert.equal(
        serializedIntegrations.includes(env.PAYSTACK_SECRET_KEY),
        false,
      );
    }
    if (env.BREVO_API_KEY) {
      assert.equal(serializedIntegrations.includes(env.BREVO_API_KEY), false);
    }

    // Every job appears once, in fixed order, including ones with no heartbeat.
    assert.deepEqual(
      health.crons.map((cron) => cron.job),
      [...CRON_JOBS],
    );
    const cronByJob = new Map(health.crons.map((cron) => [cron.job, cron]));
    for (const cron of health.crons) {
      assert.equal(cron.label, CRON_LABELS[cron.job]);
      assert.equal(cron.staleAfterMinutes, CRON_STALE_MINUTES[cron.job]);
      assert.equal(typeof cron.stale, "boolean");
    }
    assert.equal(cronByJob.get("email")?.stale, false);
    assert.equal(cronByJob.get("email")?.status, "ok");
    assert.equal(cronByJob.get("email")?.summary?.sent, 3);
    assert.equal(cronByJob.get("uploads")?.stale, true);
    assert.equal(cronByJob.get("low-stock")?.stale, false);
    assert.equal(cronByJob.get("notifications")?.status, "error");
    assert.equal(cronByJob.get("notifications")?.error, "boom");
    assert.equal(cronByJob.get("notifications")?.stale, false);
    const missing = cronByJob.get("subscriptions");
    assert.equal(missing?.stale, true);
    assert.equal(missing?.lastRunAt, null);
    assert.equal(missing?.status, null);
    assert.equal(missing?.durationMs, null);
    assert.equal(missing?.summary, null);
    assert.equal(missing?.error, null);

    // Email health splits retrying from dead failures and excludes all
    // recipient/content/stack fields.
    assert.deepEqual(health.email.counts, {
      queued: 1,
      sending: 1,
      retryingFailed: 1,
      deadFailed: 1,
    });
    assert.equal(health.email.oldestQueuedAt?.toISOString(), minutesAgo(30).toISOString());
    assert.equal(health.email.recentFailures.length, 2);
    for (const failure of health.email.recentFailures) {
      assert.deepEqual(Object.keys(failure).sort(), [
        "createdAt",
        "failedAt",
        "id",
        "lastError",
        "maxRetries",
        "queuedAt",
        "retryCount",
        "status",
      ]);
    }
    const longError = health.email.recentFailures.find(
      (failure) => failure.retryCount === 1,
    );
    assert.equal(longError?.lastError?.length, 160);
    const serializedFailures = JSON.stringify(health.email.recentFailures);
    for (const forbidden of [
      "recipient-secret@example.com",
      "Invoice 1042",
      "Private body",
      "secret stack trace",
    ]) {
      assert.equal(
        serializedFailures.includes(forbidden),
        false,
        `email health leaked ${forbidden}`,
      );
    }

    // Webhook summary covers the 24h window, while recentEvents lists newest
    // first across all ages with tenant summaries resolved.
    assert.equal(health.webhooks.windowHours, 24);
    assert.equal(health.webhooks.total, 2);
    assert.deepEqual(health.webhooks.byOutcome, {
      ...emptyWebhookOutcomeCounts(),
      error: 1,
      mismatch: 1,
    });
    assert.equal(
      health.webhooks.lastReceivedAt?.toISOString(),
      hoursAgo(1).toISOString(),
    );
    assert.equal(health.webhooks.recentEvents.length, 3);
    assert.deepEqual(
      health.webhooks.recentEvents.map((event) => event.reference),
      ["REF-ERR", "REF-MISMATCH", "REF-OLD"],
    );
    assert.deepEqual(health.webhooks.recentEvents[0].tenant, {
      id: tenant._id.toString(),
      name: "Health Test Shop",
    });
    assert.equal(health.webhooks.recentEvents[1].tenant, null);
  } finally {
    await db.close();
  }
});
