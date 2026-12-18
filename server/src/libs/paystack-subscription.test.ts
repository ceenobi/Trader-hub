import assert from "node:assert/strict";
import { test } from "node:test";
import axios from "axios";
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
