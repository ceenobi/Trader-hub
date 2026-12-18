import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dunningShouldContinue,
  invoiceReminderDue,
  trialEnded,
  trialReminderDue,
} from "./workflow-logic.js";

const DAY = 24 * 60 * 60 * 1000;

test("trial reminder is due only within the last two days of an active trial", () => {
  const now = new Date("2026-12-10T12:00:00.000Z");
  const inThreeDays = new Date(now.getTime() + 3 * DAY);
  const inOneDay = new Date(now.getTime() + 1 * DAY);

  assert.equal(trialReminderDue({ status: "trialing", trialEndsAt: inThreeDays }, now), false);
  assert.equal(trialReminderDue({ status: "trialing", trialEndsAt: inOneDay }, now), true);
  assert.equal(trialReminderDue({ status: "active", trialEndsAt: inOneDay }, now), false);
  assert.equal(trialReminderDue({ status: "trialing" }, now), false);
  assert.equal(
    trialReminderDue(
      { status: "trialing", trialEndsAt: inOneDay, cancelledAt: now },
      now,
    ),
    false,
  );
});

test("trial ended is true only after the end date while still trialing", () => {
  const now = new Date("2026-12-10T12:00:00.000Z");
  assert.equal(trialEnded({ status: "trialing", trialEndsAt: new Date(now.getTime() - 1) }, now), true);
  assert.equal(trialEnded({ status: "trialing", trialEndsAt: new Date(now.getTime() + DAY) }, now), false);
  assert.equal(trialEnded({ status: "active", trialEndsAt: new Date(now.getTime() - 1) }, now), false);
  assert.equal(
    trialEnded(
      {
        status: "trialing",
        trialEndsAt: new Date(now.getTime() - 1),
        cancelledAt: now,
      },
      now,
    ),
    false,
  );
});

test("dunning continues only while past due", () => {
  assert.equal(dunningShouldContinue({ status: "past_due" }), true);
  assert.equal(dunningShouldContinue({ status: "active" }), false);
});

test("invoice reminders apply to open bills with a balance", () => {
  const now = new Date();
  assert.equal(invoiceReminderDue({ status: "sent", balanceKobo: 100 }, now), true);
  assert.equal(invoiceReminderDue({ status: "partial", balanceKobo: 100 }, now), true);
  assert.equal(invoiceReminderDue({ status: "paid", balanceKobo: 0 }, now), false);
  assert.equal(invoiceReminderDue({ status: "sent", balanceKobo: 0 }, now), false);
});
