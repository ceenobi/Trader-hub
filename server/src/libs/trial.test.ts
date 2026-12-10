import assert from "node:assert/strict";
import { test } from "node:test";
import { getTrialEndsAt } from "./trial.js";
import { TRIAL_DAYS } from "../types/subscription.js";

test("free trial lasts seven days by default", () => {
  assert.equal(TRIAL_DAYS, 7);
  assert.equal(
    getTrialEndsAt(new Date("2026-11-23T09:30:00.000Z")).toISOString(),
    "2026-11-30T09:30:00.000Z",
  );
});

test("trial end calculation crosses month and year boundaries in UTC", () => {
  assert.equal(
    getTrialEndsAt(new Date("2026-12-29T23:59:00.000Z")).toISOString(),
    "2027-01-05T23:59:00.000Z",
  );
});

test("trial calculation does not mutate the start date", () => {
  const startedAt = new Date("2026-03-01T00:00:00.000Z");
  const original = startedAt.toISOString();
  getTrialEndsAt(startedAt);
  assert.equal(startedAt.toISOString(), original);
});

test("trial length can be overridden for testing", () => {
  assert.equal(
    getTrialEndsAt(new Date("2026-11-23T00:00:00.000Z"), 1).toISOString(),
    "2026-11-24T00:00:00.000Z",
  );
});
