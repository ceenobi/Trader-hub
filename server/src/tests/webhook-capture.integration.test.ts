import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { connectTestDb } from "./test-db.js";

/**
 * Webhook capture is deliberately minimal: one row per verified delivery,
 * normalized/sanitized fields only, and nothing persisted for rejected
 * requests. Raw payloads, signatures and customer data must never be stored.
 */
test("webhook capture stores one safe row per signed delivery and none for rejected requests", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [{ withServer }, { WebhookEvent }, { env }] =
      await Promise.all([
        import("./http-harness.js"),
        import("../models/webhook-event.model.js"),
        import("../config/keys.js"),
      ]);

    await WebhookEvent.init();

    const sign = (raw: string) =>
      createHmac("sha512", env.PAYSTACK_SECRET_KEY)
        .update(raw)
        .digest("hex");

    const postWebhook = async (
      baseUrl: string,
      payload: unknown,
      signature?: string,
    ) => {
      const raw = JSON.stringify(payload);
      const response = await fetch(`${baseUrl}/webhooks/paystack`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(signature !== undefined && {
            "x-paystack-signature": signature,
          }),
        },
        body: raw,
      });
      const json = await response.json().catch(() => null);
      return { status: response.status, json };
    };

    await withServer(async (baseUrl) => {
      const unsupported = { event: "transfer/failed<script>", data: {} };

      // Rejected requests leave no trace.
      const missingSignature = await postWebhook(baseUrl, unsupported);
      assert.equal(missingSignature.status, 400);
      const forged = await postWebhook(baseUrl, unsupported, "forged-signature");
      assert.equal(forged.status, 401);
      assert.equal(await WebhookEvent.countDocuments({}), 0);

      // Validly signed but unsupported/non-normalizable events are
      // acknowledged and recorded once with a sanitized raw event name.
      const rawUnsupported = JSON.stringify(unsupported);
      const okUnsupported = await postWebhook(
        baseUrl,
        unsupported,
        sign(rawUnsupported),
      );
      assert.equal(okUnsupported.status, 200);
      assert.equal(okUnsupported.json.body.received, true);

      let rows = await WebhookEvent.find({}).lean();
      assert.equal(rows.length, 1);
      const ignoredRow = rows[0];
      assert.equal(ignoredRow.provider, "paystack");
      assert.equal(ignoredRow.eventType, "transfer_failed_script_");
      assert.equal(ignoredRow.outcome, "ignored");
      assert.equal(ignoredRow.reference, undefined);
      assert.equal(ignoredRow.tenantId, undefined);

      // The stored document contains only normalized fields: never the raw
      // payload, signature, headers, or unsupported raw event name.
      const rawStored = await WebhookEvent.collection.findOne({
        _id: ignoredRow._id,
      });
      assert.ok(rawStored);
      const storedKeys = Object.keys(rawStored).sort();
      for (const allowed of ["_id", "createdAt", "eventType", "outcome", "provider", "__v"]) {
        assert.ok(storedKeys.includes(allowed), `expected stored key ${allowed}`);
      }
      const serializedStored = JSON.stringify(rawStored);
      for (const forbidden of [
        "transfer/failed<script>",
        "x-paystack-signature",
        "forged-signature",
        "payload",
        "headers",
      ]) {
        assert.equal(
          serializedStored.includes(forbidden),
          false,
          `stored webhook row must not include ${forbidden}`,
        );
      }

      // A recognized event with no matching local record still produces one
      // minimal ignored row with its provider event type and reference.
      const unrecognizedPayment = {
        event: "charge.success",
        data: {
          reference: "UNKNOWN-REF-1",
          amount: 500_000,
          currency: "NGN",
          paid_at: "2026-03-10T10:00:00.000Z",
          customer: { email: "buyer-secret@example.com" },
        },
      };
      const rawPayment = JSON.stringify(unrecognizedPayment);
      // Two deliveries are two rows: deduplication is the processors' job,
      // capture is per delivery.
      const first = await postWebhook(
        baseUrl,
        unrecognizedPayment,
        sign(rawPayment),
      );
      const second = await postWebhook(
        baseUrl,
        unrecognizedPayment,
        sign(rawPayment),
      );
      assert.equal(first.status, 200);
      assert.equal(second.status, 200);

      rows = await WebhookEvent.find({}).sort({ _id: 1 }).lean();
      assert.equal(rows.length, 3);
      const paymentRows = rows.filter(
        (row) => row.eventType === "charge.success",
      );
      assert.equal(paymentRows.length, 2);
      for (const row of paymentRows) {
        assert.equal(row.outcome, "ignored");
        assert.equal(row.reference, "UNKNOWN-REF-1");
        assert.equal(row.tenantId, undefined);
      }
      const rawPayments = JSON.stringify(paymentRows);
      assert.equal(rawPayments.includes("buyer-secret@example.com"), false);
      assert.equal(rawPayments.includes("UNKNOWN-SIGNATURE"), false);

      // A body claiming a known event but missing required data normalizes to
      // null: ignored with the sanitized raw name, never a half-processed row.
      const malformedKnown = { event: "charge.success", data: {} };
      const rawMalformed = JSON.stringify(malformedKnown);
      const malformed = await postWebhook(
        baseUrl,
        malformedKnown,
        sign(rawMalformed),
      );
      assert.equal(malformed.status, 200);
      assert.equal(await WebhookEvent.countDocuments({}), 4);
      const malformedRow = await WebhookEvent.findOne({
        eventType: "charge.success",
        reference: { $exists: false },
      }).lean();
      assert.ok(malformedRow);
      assert.equal(malformedRow.outcome, "ignored");
    });
  } finally {
    await db.close();
  }
});
