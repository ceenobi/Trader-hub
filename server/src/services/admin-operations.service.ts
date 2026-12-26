import { env } from "../config/keys.js";
import { isCloudinaryConfigured } from "../config/upload.js";
import { isWorkflowConfigured } from "../workflows/client.js";
import EmailQueue from "../models/email.model.js";
import CronHeartbeat from "../models/cron-heartbeat.model.js";
import {
  WebhookEvent,
  type WebhookOutcome,
} from "../models/webhook-event.model.js";
import tenantModel from "../models/tenant.model.js";
import {
  CRON_JOBS,
  CRON_LABELS,
  CRON_STALE_MINUTES,
  emptyWebhookOutcomeCounts,
  isCronStale,
} from "../libs/admin-alerts.js";

export type AdminWebhookEventItem = {
  id: string;
  provider: "paystack";
  eventType: string;
  reference: string | null;
  tenant: { id: string; name: string } | null;
  outcome: WebhookOutcome;
  createdAt: Date;
};

export type EmailHealth = {
  counts: {
    queued: number;
    sending: number;
    retryingFailed: number;
    deadFailed: number;
  };
  oldestQueuedAt: Date | null;
  recentFailures: Array<{
    id: string;
    status: "failed";
    retryCount: number;
    maxRetries: number;
    lastError: string | null;
    failedAt: Date | null;
    queuedAt: Date;
    createdAt: Date;
  }>;
};

export type WebhookSummary = {
  windowHours: 24;
  total: number;
  byOutcome: Record<WebhookOutcome, number>;
  lastReceivedAt: Date | null;
};

export const getEmailHealth = async (): Promise<EmailHealth> => {
  const retryWindow = {
    $lt: [
      { $ifNull: ["$retryCount", 0] },
      { $ifNull: ["$maxRetries", 5] },
    ],
  };
  const deadWindow = {
    $gte: [
      { $ifNull: ["$retryCount", 0] },
      { $ifNull: ["$maxRetries", 5] },
    ],
  };

  const [rows, oldest, failures] = await Promise.all([
    EmailQueue.aggregate<{
      _id: string;
      count: number;
      retrying: number;
      dead: number;
    }>([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          retrying: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ["$status", "failed"] }, retryWindow] },
                1,
                0,
              ],
            },
          },
          dead: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ["$status", "failed"] }, deadWindow] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    EmailQueue.findOne({
      $or: [
        { status: "queued" },
        { status: "failed", $expr: retryWindow },
      ],
    })
      .sort({ queuedAt: 1 })
      .select("queuedAt")
      .lean(),
    EmailQueue.find({ status: "failed" })
      .sort({ failedAt: -1, createdAt: -1 })
      .limit(10)
      .select("status retryCount maxRetries lastError failedAt queuedAt createdAt")
      .lean(),
  ]);

  let queued = 0;
  let sending = 0;
  let retryingFailed = 0;
  let deadFailed = 0;
  for (const row of rows) {
    if (row._id === "queued") queued = row.count;
    if (row._id === "sending") sending = row.count;
    retryingFailed += row.retrying;
    deadFailed += row.dead;
  }

  return {
    counts: { queued, sending, retryingFailed, deadFailed },
    oldestQueuedAt: oldest?.queuedAt ?? null,
    recentFailures: failures.map((row) => ({
      id: row._id.toString(),
      status: "failed" as const,
      retryCount: row.retryCount ?? 0,
      maxRetries: row.maxRetries ?? 5,
      lastError: row.lastError ? String(row.lastError).slice(0, 160) : null,
      failedAt: row.failedAt ?? null,
      queuedAt: row.queuedAt,
      createdAt: row.createdAt,
    })),
  };
};

export const getWebhookSummary = async (
  now: Date = new Date(),
): Promise<WebhookSummary> => {
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [rows, last] = await Promise.all([
    WebhookEvent.aggregate<{ _id: WebhookOutcome; count: number }>([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: "$outcome", count: { $sum: 1 } } },
    ]),
    WebhookEvent.findOne()
      .sort({ createdAt: -1 })
      .select("createdAt")
      .lean(),
  ]);

  const byOutcome = emptyWebhookOutcomeCounts();
  let total = 0;
  for (const row of rows) {
    if (row._id in byOutcome) {
      byOutcome[row._id] = row.count;
      total += row.count;
    }
  }

  return {
    windowHours: 24,
    total,
    byOutcome,
    lastReceivedAt: last?.createdAt ?? null,
  };
};

export const getCronHealth = async (now: Date = new Date()) => {
  const heartbeats = await CronHeartbeat.find().lean();
  const byJob = new Map(heartbeats.map((row) => [row.job, row]));

  return CRON_JOBS.map((job) => {
    const heartbeat = byJob.get(job);
    const lastRunAt = heartbeat?.ranAt ?? null;
    return {
      job,
      label: CRON_LABELS[job],
      lastRunAt,
      status: heartbeat?.status ?? null,
      durationMs: heartbeat?.durationMs ?? null,
      summary: heartbeat?.summary ?? null,
      error: heartbeat?.error ?? null,
      stale: isCronStale(job, lastRunAt, now),
      staleAfterMinutes: CRON_STALE_MINUTES[job],
    };
  });
};

export const getIntegrations = () => {
  const has = (value?: string) => Boolean(value?.trim());
  return {
    paystack: has(env.PAYSTACK_SECRET_KEY),
    paystackPlans:
      has(env.PAYSTACK_PLAN_MONTHLY) &&
      has(env.PAYSTACK_PLAN_SIX_MONTHS) &&
      has(env.PAYSTACK_PLAN_ANNUAL),
    brevo: has(env.BREVO_API_KEY),
    qstash: isWorkflowConfigured(),
    upstashRedis:
      has(env.UPSTASH_REDIS_REST_URL) && has(env.UPSTASH_REDIS_REST_TOKEN),
    upstashVector:
      has(env.UPSTASH_VECTOR_REST_URL) && has(env.UPSTASH_VECTOR_REST_TOKEN),
    cloudinary: isCloudinaryConfigured(),
    googleOAuth:
      has(env.GOOGLE_CLIENT_ID) && has(env.GOOGLE_CLIENT_SECRET),
    posthog: has(env.POSTHOG_KEY),
    sentry: has(env.SENTRY_DSN),
  };
};

export type AdminWebhookEventsQuery = {
  outcome?: WebhookOutcome;
  eventType?: string;
  tenantId?: string;
  reference?: string;
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
};

export const listAdminWebhookEvents = async (
  query: AdminWebhookEventsQuery,
): Promise<{
  items: AdminWebhookEventItem[];
  total: number;
  page: number;
  limit: number;
}> => {
  const filter: Record<string, unknown> = {};
  if (query.outcome) filter.outcome = { $eq: query.outcome };
  if (query.eventType) filter.eventType = { $eq: query.eventType };
  if (query.tenantId) filter.tenantId = { $eq: query.tenantId };
  if (query.reference) filter.reference = { $eq: query.reference };
  if (query.from || query.to) {
    filter.createdAt = {
      ...(query.from && { $gte: query.from }),
      ...(query.to && { $lte: query.to }),
    };
  }

  const [rows, total] = await Promise.all([
    WebhookEvent.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .select("provider eventType reference tenantId outcome createdAt")
      .lean(),
    WebhookEvent.countDocuments(filter),
  ]);

  const tenantIds = [
    ...new Set(
      rows
        .map((row) => row.tenantId?.toString())
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const tenants =
    tenantIds.length > 0
      ? await tenantModel
          .find({ _id: { $in: tenantIds } })
          .select("_id name")
          .lean()
      : [];
  const tenantById = new Map(
    tenants.map((tenant) => [
      tenant._id.toString(),
      { id: tenant._id.toString(), name: tenant.name as string },
    ]),
  );

  return {
    items: rows.map((row) => ({
      id: row._id.toString(),
      provider: row.provider,
      eventType: row.eventType,
      reference: row.reference ?? null,
      tenant: row.tenantId
        ? (tenantById.get(row.tenantId.toString()) ?? null)
        : null,
      outcome: row.outcome,
      createdAt: row.createdAt,
    })),
    total,
    page: query.page,
    limit: query.limit,
  };
};

export const getOperationsHealth = async (now: Date = new Date()) => {
  const [email, webhooks, crons, recentEvents] = await Promise.all([
    getEmailHealth(),
    getWebhookSummary(now),
    getCronHealth(now),
    listAdminWebhookEvents({ page: 1, limit: 10 }),
  ]);

  return {
    generatedAt: now,
    integrations: getIntegrations(),
    crons,
    email,
    webhooks: {
      ...webhooks,
      recentEvents: recentEvents.items,
    },
  };
};
