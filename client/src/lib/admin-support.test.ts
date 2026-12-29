import { describe, expect, it } from "vitest";
import {
  ADMIN_SUPPORT_ACTIONS,
  adminSupportActionPath,
  buildAdminSupportRequest,
  canManageSupportActions,
  emailRetryCopy,
  emailRetryMode,
  isSubscriptionStatusDrifted,
  isWebhookEventRetryable,
  reconciledSubscriptionStatus,
  webhookRetryNote,
} from "./admin-support";
import {
  adminApplySubscriptionPaymentSchema,
  adminReconcileSubscriptionSchema,
  adminRetryEmailQueueEntrySchema,
  adminRetryWebhookEventSchema,
} from "./validations";
import type { IUser } from "@/types";

const session = (overrides: Partial<IUser> = {}): IUser =>
  ({
    role: "super_admin",
    tenantId: "",
    twoFactorEnabled: true,
    ...overrides,
  }) as IUser;

const now = new Date("2026-03-10T12:00:00.000Z");
const future = "2026-03-20T12:00:00.000Z";
const past = "2026-03-01T12:00:00.000Z";

describe("canManageSupportActions", () => {
  it("allows only super_admin staff sessions without a tenant membership", () => {
    expect(canManageSupportActions(session())).toBe(true);
    expect(canManageSupportActions(session({ role: "admin" }))).toBe(false);
    expect(
      canManageSupportActions(
        session({ role: "super_admin", tenantId: "64b000000000000000000001" }),
      ),
    ).toBe(false);
    expect(canManageSupportActions(session({ role: "user" }))).toBe(false);
    expect(canManageSupportActions(null)).toBe(false);
    expect(canManageSupportActions(undefined)).toBe(false);
  });
});

describe("admin support action paths and configs", () => {
  it("maps each action to its server path with encoded ids", () => {
    expect(
      adminSupportActionPath({
        action: "retry-webhook",
        eventId: "event-1",
      }),
    ).toBe("/admin/webhook-events/event-1/retry");
    expect(
      adminSupportActionPath({ action: "retry-email", emailId: "email-1" }),
    ).toBe("/admin/email-queue/email-1/retry");
    expect(
      adminSupportActionPath({
        action: "reconcile-subscription",
        tenantId: "tenant-1",
      }),
    ).toBe("/admin/businesses/tenant-1/subscription/reconcile");
    expect(
      adminSupportActionPath({
        action: "apply-subscription-payment",
        tenantId: "tenant-1",
      }),
    ).toBe("/admin/businesses/tenant-1/subscription/apply-payment");

    expect(
      adminSupportActionPath({ action: "retry-email", emailId: "a/b" }),
    ).toBe("/admin/email-queue/a%2Fb/retry");
    expect(
      adminSupportActionPath({
        action: "reconcile-subscription",
        tenantId: "a/b",
      }),
    ).toBe("/admin/businesses/a%2Fb/subscription/reconcile");
  });

  it("matches each server confirmation phrase", () => {
    expect(ADMIN_SUPPORT_ACTIONS["retry-webhook"].confirmation).toBe("RETRY");
    expect(ADMIN_SUPPORT_ACTIONS["retry-email"].confirmation).toBe("RETRY");
    expect(ADMIN_SUPPORT_ACTIONS["reconcile-subscription"].confirmation).toBe(
      "RECONCILE",
    );
    expect(
      ADMIN_SUPPORT_ACTIONS["apply-subscription-payment"].confirmation,
    ).toBe("APPLY");
  });
});

describe("buildAdminSupportRequest", () => {
  it("trims the required reason and keeps the exact confirmation", () => {
    expect(
      buildAdminSupportRequest({
        reason: "  Stuck in expired state  ",
        confirmation: "RECONCILE",
      }),
    ).toEqual({ reason: "Stuck in expired state", confirmation: "RECONCILE" });
  });
});

describe("webhook retry eligibility", () => {
  const base = {
    outcome: "error" as const,
    eventType: "charge.success",
    reference: "REF-1",
  };

  it("allows only failed charge.success deliveries with a reference", () => {
    expect(isWebhookEventRetryable(base)).toBe(true);
    expect(isWebhookEventRetryable({ ...base, outcome: "applied" })).toBe(false);
    expect(isWebhookEventRetryable({ ...base, outcome: "mismatch" })).toBe(
      false,
    );
    expect(
      isWebhookEventRetryable({ ...base, eventType: "subscription.create" }),
    ).toBe(false);
    expect(isWebhookEventRetryable({ ...base, reference: null })).toBe(false);
    expect(isWebhookEventRetryable({ ...base, reference: "" })).toBe(false);
  });

  it("explains why an ineligible row stays read-only", () => {
    expect(webhookRetryNote({ ...base, outcome: "duplicate" })).toBe(
      "Not failed",
    );
    expect(
      webhookRetryNote({ ...base, eventType: "invoice.payment_failed" }),
    ).toBe("Provider replay only");
    expect(webhookRetryNote({ ...base, reference: null })).toBe(
      "No reference recorded",
    );
    expect(webhookRetryNote(base)).toBe("");
  });
});

describe("email retry copy", () => {
  it("requeues dead failures and marks retrying failures due now", () => {
    expect(emailRetryMode({ retryCount: 5, maxRetries: 5 })).toBe("requeued");
    expect(emailRetryMode({ retryCount: 2, maxRetries: 5 })).toBe("retry_now");

    const dead = emailRetryCopy({ retryCount: 5, maxRetries: 5 });
    expect(dead.mode).toBe("requeued");
    expect(dead.dialogTitle).toMatch(/requeue/i);
    expect(dead.submitLabel).toBe("Requeue email");

    const retrying = emailRetryCopy({ retryCount: 1, maxRetries: 5 });
    expect(retrying.mode).toBe("retry_now");
    expect(retrying.dialogTitle).toMatch(/due now/i);
    expect(retrying.submitLabel).toBe("Make due now");
  });
});

describe("client support action schemas", () => {
  const cases = [
    {
      schema: adminRetryWebhookEventSchema,
      phrase: "RETRY",
    },
    {
      schema: adminRetryEmailQueueEntrySchema,
      phrase: "RETRY",
    },
    {
      schema: adminReconcileSubscriptionSchema,
      phrase: "RECONCILE",
    },
    {
      schema: adminApplySubscriptionPaymentSchema,
      phrase: "APPLY",
    },
  ];

  it("require a trimmed reason of 1..300 characters and the exact phrase", () => {
    for (const { schema, phrase } of cases) {
      expect(
        schema.safeParse({ reason: "  Needed repair  ", confirmation: phrase })
          .success,
      ).toBe(true);
      expect(schema.safeParse({ reason: "   ", confirmation: phrase }).success).toBe(
        false,
      );
      expect(
        schema.safeParse({ reason: "r".repeat(301), confirmation: phrase })
          .success,
      ).toBe(false);
      const wrong = schema.safeParse({
        reason: "Valid reason",
        confirmation: phrase.toLowerCase(),
      });
      expect(wrong.success).toBe(false);
      if (!wrong.success) {
        expect(wrong.error.issues[0].message).toBe(
          `Type ${phrase} to confirm.`,
        );
      }
      expect(
        schema.safeParse({
          reason: "Valid reason",
          confirmation: phrase,
          extra: "nope",
        }).success,
      ).toBe(false);
    }
  });
});

describe("subscription drift helpers", () => {
  it("detects expired paid and trial periods", () => {
    expect(
      isSubscriptionStatusDrifted(
        { status: "active", currentPeriodEnd: future },
        now,
      ),
    ).toBe(false);
    expect(
      isSubscriptionStatusDrifted(
        { status: "active", currentPeriodEnd: past },
        now,
      ),
    ).toBe(true);
    expect(isSubscriptionStatusDrifted({ status: "active" }, now)).toBe(true);
    expect(
      isSubscriptionStatusDrifted(
        { status: "non_renewing", currentPeriodEnd: future },
        now,
      ),
    ).toBe(false);
    expect(
      isSubscriptionStatusDrifted({ status: "past_due", currentPeriodEnd: past }, now),
    ).toBe(true);
    expect(
      isSubscriptionStatusDrifted({ status: "trialing", trialEndsAt: future }, now),
    ).toBe(false);
    expect(
      isSubscriptionStatusDrifted({ status: "trialing", trialEndsAt: past }, now),
    ).toBe(true);
    expect(isSubscriptionStatusDrifted({ status: "trialing" }, now)).toBe(true);
    expect(
      isSubscriptionStatusDrifted(
        { status: "trialing", trialStartedAt: future },
        now,
      ),
    ).toBe(true);
  });

  it("recovers expired rows with a current period or trial and ignores pending", () => {
    expect(
      reconciledSubscriptionStatus(
        { status: "expired", currentPeriodEnd: future, willRenew: true },
        now,
      ),
    ).toBe("active");
    expect(
      reconciledSubscriptionStatus(
        { status: "expired", currentPeriodEnd: future, willRenew: false },
        now,
      ),
    ).toBe("non_renewing");
    expect(
      reconciledSubscriptionStatus(
        { status: "expired", currentPeriodEnd: past, trialEndsAt: future },
        now,
      ),
    ).toBe("trialing");
    expect(
      reconciledSubscriptionStatus(
        { status: "expired", currentPeriodEnd: past, trialEndsAt: past },
        now,
      ),
    ).toBeNull();
    expect(
      reconciledSubscriptionStatus(
        { status: "pending", currentPeriodEnd: past },
        now,
      ),
    ).toBeNull();
    expect(
      reconciledSubscriptionStatus(
        { status: "active", currentPeriodEnd: future },
        now,
      ),
    ).toBeNull();
    expect(
      reconciledSubscriptionStatus(
        { status: "trialing", trialStartedAt: future },
        now,
      ),
    ).toBeNull();
    expect(
      reconciledSubscriptionStatus(
        { status: "trialing", trialStartedAt: past },
        now,
      ),
    ).toBe("expired");
  });
});
