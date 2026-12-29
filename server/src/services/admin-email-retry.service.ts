import { Types } from "mongoose";
import EmailQueue from "../models/email.model.js";
import type { AdminSupportResult } from "../types/admin-support.js";
import { recordAudit } from "./audit.service.js";
import {
  normalizeRequiredControlReason,
  SUSPENSION_REASON_MESSAGE,
  type SuspensionActor,
} from "./tenant-suspension.service.js";

const auditActorFields = (actor: SuspensionActor) => ({
  ...(actor.ip && { ip: actor.ip }),
  ...(actor.userAgent && { userAgent: actor.userAgent }),
});

/**
 * Deliberately excludes recipients, subject, body and error text: a support
 * retry must never read or return email content.
 */
const EMAIL_QUEUE_RETRY_SELECT = "status retryCount maxRetries nextRetryAt tenantId";

/**
 * Makes one failed email eligible for the next cron run without touching
 * active deliveries:
 *
 * - Dead failures (`retryCount >= maxRetries`) are requeued with a fresh retry
 *   budget so the cron's normal claim/backoff path owns delivery.
 * - Retrying failures become due immediately (`nextRetryAt = now`) without
 *   changing the retry counter.
 *
 * Nothing is sent from this service, so duplicates remain impossible.
 */
export const retryEmailQueueEntryService = async ({
  emailId,
  reason,
  actor,
}: {
  emailId: string;
  reason: string;
  actor: SuspensionActor;
}): Promise<AdminSupportResult> => {
  const trimmed = normalizeRequiredControlReason(reason);
  if (!trimmed) {
    return { success: false, status: 400, message: SUSPENSION_REASON_MESSAGE };
  }
  if (!Types.ObjectId.isValid(emailId)) {
    return {
      success: false,
      status: 404,
      message: "Email queue entry not found.",
    };
  }

  const initial = await EmailQueue.findById(emailId)
    .select(EMAIL_QUEUE_RETRY_SELECT)
    .lean();
  if (!initial) {
    return {
      success: false,
      status: 404,
      message: "Email queue entry not found.",
    };
  }

  const now = new Date();
  let tenantId: Types.ObjectId | null = initial.tenantId ?? null;
  let mode: "requeued" | "retry_now" | null = null;
  let auditRetryCount = 0;
  let auditMaxRetries = 5;

  // Re-read after a missed conditional update (the row may have been claimed
  // or crossed into the dead state between the read and the write).
  for (let attempt = 0; attempt < 3 && !mode; attempt += 1) {
    const row =
      attempt === 0
        ? initial
        : await EmailQueue.findById(emailId)
            .select(EMAIL_QUEUE_RETRY_SELECT)
            .lean();
    if (!row) {
      return {
        success: true,
        changed: false,
        message: "This email is no longer in the queue.",
      };
    }
    if (row.status === "sent") {
      return {
        success: false,
        status: 409,
        message: "This email was already sent.",
      };
    }
    if (row.status === "sending") {
      return {
        success: false,
        status: 409,
        message:
          "This email is currently being sent. Wait for the delivery attempt to finish.",
      };
    }
    if (row.status === "queued") {
      return {
        success: true,
        changed: false,
        message: "This email is already queued.",
      };
    }

    tenantId = row.tenantId ?? null;
    const retryCount = row.retryCount ?? 0;
    const maxRetries = row.maxRetries ?? 5;

    if (retryCount >= maxRetries) {
      const claimed = await EmailQueue.findOneAndUpdate(
        {
          _id: row._id,
          status: "failed",
          $expr: {
            $gte: [
              { $ifNull: ["$retryCount", 0] },
              { $ifNull: ["$maxRetries", 5] },
            ],
          },
        },
        {
          $set: { status: "queued", retryCount: 0 },
          // A dead row with maxRetries 0 would never satisfy the cron's
          // `retryCount < maxRetries` due filter; give the requeue at least
          // one attempt.
          $max: { maxRetries: 1 },
          $unset: {
            lastError: 1,
            lastErrorStack: 1,
            nextRetryAt: 1,
            failedAt: 1,
          },
        },
        { returnDocument: "after" },
      );
      if (claimed) {
        mode = "requeued";
        auditRetryCount = retryCount;
        auditMaxRetries = Math.max(maxRetries, 1);
      }
    } else if (row.nextRetryAt && row.nextRetryAt.getTime() > now.getTime()) {
      const claimed = await EmailQueue.findOneAndUpdate(
        {
          _id: row._id,
          status: "failed",
          nextRetryAt: { $gt: now },
          $expr: {
            $lt: [
              { $ifNull: ["$retryCount", 0] },
              { $ifNull: ["$maxRetries", 5] },
            ],
          },
        },
        { $set: { nextRetryAt: now } },
        { returnDocument: "after" },
      );
      if (claimed) {
        mode = "retry_now";
        auditRetryCount = retryCount;
        auditMaxRetries = maxRetries;
      }
    } else {
      return {
        success: true,
        changed: false,
        message: "This email is already due for retry.",
      };
    }
  }

  if (!mode) {
    return {
      success: true,
      changed: false,
      message: "This email is already due for retry.",
    };
  }

  await recordAudit({
    tenantId: tenantId ? tenantId.toString() : null,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: "email_queue_retried",
    targetType: "email_queue",
    targetId: emailId,
    summary:
      mode === "requeued"
        ? "Requeued a permanently failed email"
        : "Made a failed email due for retry",
    metadata: {
      reason: trimmed,
      mode,
      retryCount: auditRetryCount,
      maxRetries: auditMaxRetries,
    },
    ...auditActorFields(actor),
  });

  return {
    success: true,
    changed: true,
    message:
      mode === "requeued"
        ? "Email requeued for delivery."
        : "Email marked due for the next retry run.",
  };
};
