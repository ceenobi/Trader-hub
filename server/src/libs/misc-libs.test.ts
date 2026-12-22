import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  addBillingPeriod,
  getNextPeriodEnd,
} from "./billing-period.js";
import {
  ALL_NOTIFICATION_TYPES,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_TYPES,
  categoryForType,
  typesForCategories,
} from "./notification-types.js";
import { businessSlug } from "./slug.js";
import { verifyPaystackWebhookSignature } from "./paystack-webhook-signature.js";
import { canWriteWithSubscription } from "./subscription-access.js";
import {
  generateOTP,
  generateResetToken,
  getOtpExpiry,
  getTokenExpiry,
  hashToken,
  timingSafeStringEqual,
} from "./utils.js";
import tryCatchFn from "./tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
  sendTsResponse,
} from "./response-handlers.js";
import { forwardAuthCookies } from "./session.js";
import { compressionOptions, helmetOptions } from "./options.js";
import { generateCacheKey } from "./cache.js";
import type { Request } from "express";

test("billing periods clamp end-of-month dates and reject invalid lengths", () => {
  const jan31 = new Date("2026-01-31T12:00:00.000Z");
  assert.equal(
    addBillingPeriod(jan31, 1).toISOString(),
    "2026-02-28T12:00:00.000Z",
  );
  assert.equal(
    addBillingPeriod(new Date("2024-01-31T12:00:00.000Z"), 1).toISOString(),
    "2024-02-29T12:00:00.000Z",
  );
  assert.equal(
    addBillingPeriod(new Date("2026-12-31T12:00:00.000Z"), 2).toISOString(),
    "2027-02-28T12:00:00.000Z",
  );
  assert.throws(() => addBillingPeriod(jan31, 0), RangeError);
  assert.throws(() => addBillingPeriod(jan31, 1.5), RangeError);
});

test("next period end prefers a future scheduled payment and otherwise extends the current period", () => {
  const paidAt = new Date("2026-12-15T00:00:00.000Z");
  const scheduled = new Date("2027-01-20T00:00:00.000Z");
  assert.equal(
    getNextPeriodEnd(paidAt, scheduled, undefined, 1).toISOString(),
    scheduled.toISOString(),
  );
  assert.equal(
    getNextPeriodEnd(paidAt, new Date("2026-12-01T00:00:00.000Z"), undefined, 1).toISOString(),
    "2027-01-15T00:00:00.000Z",
  );
  assert.equal(
    getNextPeriodEnd(
      paidAt,
      undefined,
      new Date("2027-02-01T00:00:00.000Z"),
      6,
    ).toISOString(),
    "2027-08-01T00:00:00.000Z",
  );
  assert.equal(
    getNextPeriodEnd(
      paidAt,
      undefined,
      new Date("2026-11-01T00:00:00.000Z"),
      3,
    ).toISOString(),
    "2027-03-15T00:00:00.000Z",
  );
});

test("notification types map to exactly one category and filter unknowns", () => {
  assert.equal(ALL_NOTIFICATION_TYPES.length, 15);
  for (const category of NOTIFICATION_CATEGORIES) {
    for (const type of NOTIFICATION_TYPES[category]) {
      assert.equal(categoryForType(type), category);
    }
  }
  assert.equal(categoryForType("unknown"), undefined);
  assert.deepEqual(typesForCategories(["team", "unknown", "stock"]), [
    "member_joined",
    "low_stock",
    "purchase_order_overdue",
  ]);
  assert.deepEqual(typesForCategories([]), []);
});

test("slugs normalize names and fall back for symbol-only business names", () => {
  assert.equal(businessSlug("Ada Fabrics", "1234567890abcdef"), "ada-fabrics-abcdef");
  assert.equal(businessSlug("  Café & Co.  ", "id-123456"), "cafe-co-123456");
  assert.equal(businessSlug("!!!", "abcdef123456"), "business-123456");
  assert.equal(businessSlug("A".repeat(80), "abcdef123456").length, 47);
});

test("Paystack webhook signatures require a valid hex HMAC", () => {
  const secret = "sk_test_secret";
  const body = Buffer.from(JSON.stringify({ event: "charge.success" }));
  const signature = createHmac("sha512", secret).update(body).digest("hex");
  assert.equal(verifyPaystackWebhookSignature(body, signature, secret), true);
  assert.equal(verifyPaystackWebhookSignature(body, signature.toUpperCase(), secret), true);
  assert.equal(verifyPaystackWebhookSignature(body, "deadbeef", secret), false);
  assert.equal(verifyPaystackWebhookSignature(body, signature, "wrong"), false);
  assert.equal(verifyPaystackWebhookSignature(Buffer.from("other"), signature, secret), false);
});

test("subscription writes are gated except during first-time onboarding", () => {
  for (const status of ["trialing", "active", "non_renewing", "past_due"] as const) {
    assert.equal(canWriteWithSubscription(status, true), true);
    assert.equal(canWriteWithSubscription(status, false), true);
  }
  for (const status of ["expired", "cancelled", "paused"] as const) {
    assert.equal(canWriteWithSubscription(status, true), false);
    assert.equal(canWriteWithSubscription(status, false), false);
  }
  assert.equal(canWriteWithSubscription("none", false), true);
  assert.equal(canWriteWithSubscription("none", true), false);
  assert.equal(canWriteWithSubscription("none", undefined), false);
});

test("OTP, token and comparison helpers are cryptographically safe and timed", () => {
  const otp = generateOTP();
  assert.match(otp, /^\d{6}$/);
  const token = generateResetToken();
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(hashToken(token), hashToken(token));
  assert.notEqual(hashToken(token), token);
  assert.equal(timingSafeStringEqual("secret", "secret"), true);
  assert.equal(timingSafeStringEqual("secret", "secreT"), false);
  assert.equal(timingSafeStringEqual("short", "longer"), false);
  const now = Date.now();
  assert.ok(getOtpExpiry().getTime() >= now + 14 * 60_000);
  assert.ok(getTokenExpiry(5).getTime() >= now + 4 * 60_000);
  assert.ok(getTokenExpiry().getTime() >= now + 14 * 60_000);
});

test("tryCatchFn forwards thrown errors and preserves successful work", async () => {
  let captured: unknown;
  let handler: ((req: unknown, res: unknown, next: (error: unknown) => void) => Promise<void>) | undefined;
  handler = tryCatchFn(async (req: any) => {
    if (req.fail) throw new Error("boom");
    captured = req.value;
  });
  assert.ok(handler);

  await handler({ value: 7 }, {}, (error) => {
    throw new Error(`unexpected next ${String(error)}`);
  });
  assert.equal(captured, 7);

  await new Promise<void>((resolve) => {
    void handler!({ fail: true }, {}, (error) => {
      assert.equal((error as Error).message, "boom");
      resolve();
    });
  });
});

test("response helpers keep the shared envelope and include optional details", () => {
  const res = () => {
    const calls: Array<{ status: number; body: unknown }> = [];
    return {
      calls,
      status(code: number) {
        return {
          json(body: unknown) {
            calls.push({ status: code, body });
          },
        };
      },
    };
  };

  const success = res();
  sendSuccessResponse(success as any, 201, {
    success: true,
    message: "Created",
    body: { _id: "1" },
  });
  assert.deepEqual(success.calls, [
    {
      status: 201,
      body: { success: true, message: "Created", body: { _id: "1" } },
    },
  ]);

  const failure = res();
  sendErrorResponse(failure as any, 400, "Invalid", [{ path: "name" }]);
  assert.deepEqual(failure.calls, [
    {
      status: 400,
      body: {
        success: false,
        message: "Invalid",
        details: [{ path: "name" }],
      },
    },
  ]);

  const noDetails = res();
  sendErrorResponse(noDetails as any, 404, "Missing");
  assert.deepEqual(noDetails.calls[0].body, {
    success: false,
    message: "Missing",
  });

  const raw = res();
  sendTsResponse(raw as any, 204, null);
  assert.deepEqual(raw.calls, [{ status: 204, body: null }]);
});

test("forwardAuthCookies copies every Better Auth set-cookie header", () => {
  const appended: string[] = [];
  const res = {
    append(name: string, value: string) {
      assert.equal(name, "Set-Cookie");
      appended.push(value);
    },
  };
  const headers = new Headers();
  headers.append("set-cookie", "a=1; Path=/");
  headers.append("set-cookie", "b=2; Path=/");
  forwardAuthCookies(res as any, { headers } as any);
  assert.deepEqual(appended, ["a=1; Path=/", "b=2; Path=/"]);
});

test("compression skips images, binaries, event streams and opted-out requests", () => {
  const filter = compressionOptions.filter!;
  const res = (type: string) => ({ getHeader: () => type });
  assert.equal(filter({ headers: {} } as any, res("application/json") as any), true);
  assert.equal(filter({ headers: {} } as any, res("text/html; charset=utf-8") as any), true);
  for (const type of [
    "image/jpeg",
    "image/png",
    "application/octet-stream",
    "application/pdf",
    "application/zip",
    "text/event-stream",
  ]) {
    assert.equal(filter({ headers: {} } as any, res(type) as any), false, type);
  }
  assert.equal(
    filter({ headers: { "x-no-compression": "1" } } as any, res("application/json") as any),
    false,
  );
});

test("helmet options lock down framing and cross-origin policies", () => {
  assert.equal(helmetOptions.frameguard.action, "deny");
  assert.equal(helmetOptions.crossOriginEmbedderPolicy, false);
  assert.equal(helmetOptions.noSniff, true);
  assert.equal(helmetOptions.xssFilter, true);
  assert.equal(helmetOptions.referrerPolicy.policy, "strict-origin-when-cross-origin");
  assert.ok(helmetOptions.contentSecurityPolicy.directives.formAction.includes("'self'"));
});

test("cache keys separate members by location scope", () => {
  const fakeRequest = (storeIds: string[] | null, role = "manager") =>
    ({
      baseUrl: "/v1",
      path: "/products",
      query: { page: "1" },
      tenant: { id: "tenant-1", role, storeIds },
      session: {},
    }) as unknown as Request;

  const owner = generateCacheKey(fakeRequest(null, "owner"));
  const managerA = generateCacheKey(fakeRequest(["store-a"]));
  const managerAB = generateCacheKey(fakeRequest(["store-b", "store-a"]));
  const managerBA = generateCacheKey(fakeRequest(["store-a", "store-b"]));

  // Two members with different location access must never share a response.
  assert.match(owner, /:s:all$/);
  assert.notEqual(owner, managerA);
  assert.notEqual(managerA, managerAB);
  assert.notEqual(managerA, generateCacheKey(fakeRequest(["store-b"])));
  // Assignment order does not fragment the cache.
  assert.equal(managerAB, managerBA);
});
