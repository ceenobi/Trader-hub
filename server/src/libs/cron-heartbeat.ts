import logger from "../config/logger.js";
import CronHeartbeat, { type CronJob } from "../models/cron-heartbeat.model.js";

const MAX_SUMMARY_KEYS = 10;
const MAX_SUMMARY_DEPTH = 2;
const MAX_ERROR_LENGTH = 200;

/** Keeps only finite numbers from plain objects, capped and bounded in depth. */
export const numericSummary = (
  value: unknown,
  depth = 0,
  out: Record<string, number> = {},
): Record<string, number> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  if (depth > MAX_SUMMARY_DEPTH) return out;
  for (const [key, entry] of Object.entries(
    value as Record<string, unknown>,
  )) {
    if (Object.keys(out).length >= MAX_SUMMARY_KEYS) break;
    if (typeof entry === "number" && Number.isFinite(entry)) {
      out[key] = entry;
    } else if (
      entry &&
      typeof entry === "object" &&
      !Array.isArray(entry) &&
      depth < MAX_SUMMARY_DEPTH
    ) {
      numericSummary(entry, depth + 1, out);
    }
  }
  return out;
};

const truncateError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, " ").trim().slice(0, MAX_ERROR_LENGTH);
};

const writeHeartbeat = async (input: {
  job: CronJob;
  status: "ok" | "error";
  ranAt: Date;
  durationMs: number;
  summary?: Record<string, number>;
  error?: string;
}): Promise<void> => {
  try {
    await CronHeartbeat.updateOne(
      { job: input.job },
      {
        $set: {
          status: input.status,
          ranAt: input.ranAt,
          durationMs: input.durationMs,
          ...(input.summary !== undefined && { summary: input.summary }),
          ...(input.error !== undefined && { error: input.error }),
        },
        $unset: {
          ...(input.status === "ok" ? { error: 1 } : {}),
        },
      },
      { upsert: true },
    );
  } catch (error) {
    logger.warn({ err: error, job: input.job }, "Cron heartbeat write failed");
  }
};

/**
 * Runs one scheduled job and records its latest heartbeat. The write is
 * best-effort; the job's own result/error reaches the caller unchanged.
 */
export const runCronWithHeartbeat = async <T>(
  job: CronJob,
  work: () => Promise<T>,
): Promise<T> => {
  const startedAt = Date.now();
  const ranAt = new Date();
  try {
    const result = await work();
    const summary = numericSummary(result);
    await writeHeartbeat({
      job,
      status: "ok",
      ranAt,
      durationMs: Date.now() - startedAt,
      ...(Object.keys(summary).length > 0 && { summary }),
    });
    return result;
  } catch (error) {
    await writeHeartbeat({
      job,
      status: "error",
      ranAt,
      durationMs: Date.now() - startedAt,
      error: truncateError(error),
    });
    throw error;
  }
};
