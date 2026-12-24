import assert from "node:assert/strict";
import { test } from "node:test";
import axios from "axios";
import { env } from "../config/keys.js";
import { paystackProvider } from "../services/paystack.provider.js";

type GetStub = typeof axios.get;

const stubAxiosGet = (handler: (url: string) => unknown) => {
  const mutable = axios as unknown as { get: GetStub };
  mutable.get = (async (url: string) => handler(url)) as unknown as GetStub;
};

test("subscription management link is requested from Paystack and must be https", async () => {
  const mutable = axios as unknown as { get: GetStub };
  const original = axios.get;

  try {
    let requestedUrl = "";
    stubAxiosGet((url) => {
      requestedUrl = url;
      return {
        data: {
          status: true,
          message: "Link generated",
          data: {
            link: "https://paystack.com/manage/subscriptions/SUB_abc?subscription_token=tok",
          },
        },
      };
    });

    const link = await paystackProvider.getSubscriptionManageLink("SUB_abc");
    assert.equal(
      link,
      "https://paystack.com/manage/subscriptions/SUB_abc?subscription_token=tok",
    );
    assert.equal(
      requestedUrl,
      "https://api.paystack.co/subscription/SUB_abc/manage/link",
    );

    stubAxiosGet((url) => {
      assert.match(url, /subscription\/SUB%20one\/manage\/link$/);
      return {
        data: {
          status: true,
          message: "ok",
          data: { link: "https://paystack.com/manage/subscriptions/SUB_one" },
        },
      };
    });
    await paystackProvider.getSubscriptionManageLink("SUB one");

    stubAxiosGet(() => ({
      data: {
        status: true,
        message: "ok",
        data: { link: "http://insecure.example/manage" },
      },
    }));
    await assert.rejects(
      () => paystackProvider.getSubscriptionManageLink("SUB_abc"),
      /insecure/i,
    );

    stubAxiosGet(() => ({
      data: { status: true, message: "ok", data: { link: "not a url" } },
    }));
    await assert.rejects(
      () => paystackProvider.getSubscriptionManageLink("SUB_abc"),
      /invalid/i,
    );

    stubAxiosGet(() => ({
      data: { status: false, message: "Subscription not found", data: {} },
    }));
    await assert.rejects(
      () => paystackProvider.getSubscriptionManageLink("SUB_abc"),
      /Subscription not found/,
    );

    stubAxiosGet(() => ({
      data: { status: true, message: "Link missing", data: {} },
    }));
    await assert.rejects(
      () => paystackProvider.getSubscriptionManageLink("SUB_abc"),
      /Link missing/,
    );
  } finally {
    mutable.get = original;
  }
});

test("a renewal charge.success carries the plan and customer but no subscription code", () => {
  const event = paystackProvider.normalizeWebhookEvent({
    event: "charge.success",
    data: {
      id: 6890010165,
      status: "success",
      reference: "renewal-reference-1",
      amount: 500_000,
      currency: "NGN",
      paid_at: "2026-12-23T11:15:44.000Z",
      metadata: { invoice_action: "update" },
      customer: {
        customer_code: "CUS_86y82fl0ogmhb4t",
        email: "owner@example.com",
      },
      plan: env.PAYSTACK_PLAN_MONTHLY,
      plan_object: {
        plan_code: env.PAYSTACK_PLAN_MONTHLY,
        amount: 500_000,
        interval: "monthly",
      },
    },
  });

  assert.equal(event?.type, "payment.succeeded");
  if (event?.type !== "payment.succeeded") return;
  assert.equal(event.reference, "renewal-reference-1");
  assert.equal(event.amount, 500_000);
  assert.equal(event.planId, "monthly");
  assert.equal(event.customerCode, "CUS_86y82fl0ogmhb4t");
  assert.equal(event.customerEmail, "owner@example.com");
  assert.deepEqual(event.paidAt, new Date("2026-12-23T11:15:44.000Z"));
  assert.equal(event.subscriptionCode, undefined);
});

test("an invoice.update carries the subscription code and transaction reference", () => {
  const event = paystackProvider.normalizeWebhookEvent({
    event: "invoice.update",
    data: {
      invoice_code: "INV_abc",
      status: "success",
      paid: true,
      paid_at: "2026-12-23T11:15:44.000Z",
      subscription: {
        status: "active",
        subscription_code: "SUB_ir6w2i2b9fkvex0",
        next_payment_date: "2027-01-23T11:14:00.000Z",
      },
      customer: {
        customer_code: "CUS_86y82fl0ogmhb4t",
        email: "owner@example.com",
      },
      transaction: {
        reference: "renewal-reference-1",
        status: "success",
        amount: 500_000,
        currency: "NGN",
      },
    },
  });

  assert.equal(event?.type, "payment.succeeded");
  if (event?.type !== "payment.succeeded") return;
  assert.equal(event.reference, "renewal-reference-1");
  assert.equal(event.amount, 500_000);
  assert.equal(event.currency, "NGN");
  assert.equal(event.subscriptionCode, "SUB_ir6w2i2b9fkvex0");
  assert.equal(event.customerCode, "CUS_86y82fl0ogmhb4t");
  assert.equal(event.customerEmail, "owner@example.com");
  assert.deepEqual(
    event.nextPaymentAt,
    new Date("2027-01-23T11:14:00.000Z"),
  );
});

test("subscription.create keeps the code even before the local plan is active", () => {
  const event = paystackProvider.normalizeWebhookEvent({
    event: "subscription.create",
    data: {
      status: "active",
      subscription_code: "SUB_ir6w2i2b9fkvex0",
      next_payment_date: "2027-01-23T11:14:00.000Z",
      customer: {
        customer_code: "CUS_86y82fl0ogmhb4t",
        email: "owner@example.com",
      },
      plan: { plan_code: env.PAYSTACK_PLAN_MONTHLY },
    },
  });

  assert.equal(event?.type, "subscription.created");
  if (event?.type !== "subscription.created") return;
  assert.equal(event.subscriptionCode, "SUB_ir6w2i2b9fkvex0");
  assert.equal(event.customerCode, "CUS_86y82fl0ogmhb4t");
  assert.equal(event.customerEmail, "owner@example.com");
  assert.deepEqual(
    event.nextPaymentAt,
    new Date("2027-01-23T11:14:00.000Z"),
  );
});
