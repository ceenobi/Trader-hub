import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatNairaFromKobo,
  getRangeBucketKey,
  getRangeCurrentKey,
  getRangeSeries,
  getRangeWindow,
  lagosDateKey,
  startOfLagosDay,
  startOfLagosMonth,
} from "./payment-metrics.js";

test("startOfLagosDay resolves to Lagos midnight as a UTC instant", () => {
  assert.equal(
    startOfLagosDay(new Date("2026-12-11T23:30:00.000Z")).toISOString(),
    "2026-12-11T23:00:00.000Z",
  );
});

test("startOfLagosMonth resolves to the first day at Lagos midnight", () => {
  assert.equal(
    startOfLagosMonth(new Date("2026-12-12T10:30:00.000Z")).toISOString(),
    "2026-11-30T23:00:00.000Z",
  );
});

test("PDF money text uses NGN and two decimals", () => {
  assert.equal(formatNairaFromKobo(123_456), "NGN 1,234.56");
  assert.equal(formatNairaFromKobo(0), "NGN 0.00");
});

test("lagosDateKey uses the Lagos calendar day, not UTC", () => {
  assert.equal(lagosDateKey(new Date("2026-12-11T23:30:00.000Z")), "2026-12-12");
});

test("today window starts at Lagos midnight and compares the same elapsed time", () => {
  const now = new Date("2026-12-12T10:30:00.000Z"); // 11:30 in Lagos
  const window = getRangeWindow("today", now);

  assert.equal(window.start.toISOString(), "2026-12-11T23:00:00.000Z");
  assert.equal(window.end, now);
  assert.equal(window.previousStart.toISOString(), "2026-12-10T23:00:00.000Z");
  assert.equal(window.previousEnd.toISOString(), "2026-12-11T10:30:00.000Z");
});

test("week window starts on Monday and lists Monday to Sunday", () => {
  const now = new Date("2026-12-12T10:30:00.000Z");
  const window = getRangeWindow("week", now);
  const series = getRangeSeries("week", now);

  assert.equal(lagosDateKey(window.start), "2026-12-07");
  assert.equal(new Date(`${series[0].key}T00:00:00.000Z`).getUTCDay(), 1);
  assert.equal(series.length, 7);
  assert.deepEqual(
    series.map((point) => point.label),
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  );
  assert.equal(series[5].key, lagosDateKey(now));
});

test("month window covers calendar weeks and clamps short months", () => {
  const now = new Date("2026-03-31T11:00:00.000Z"); // 12:00 in Lagos
  const window = getRangeWindow("month", now);
  const series = getRangeSeries("month", now);

  assert.equal(lagosDateKey(window.start), "2026-03-01");
  assert.equal(lagosDateKey(window.previousStart), "2026-02-01");
  // February is shorter than March-to-date, so the previous window stops early.
  assert.equal(window.previousEnd.getTime(), window.start.getTime());
  assert.deepEqual(
    series.map((point) => point.label),
    ["1–7", "8–14", "15–21", "22–28", "29–31"],
  );
});

test("range bucket keys map aggregation buckets onto series points", () => {
  assert.equal(getRangeBucketKey("today", "09"), "3");
  assert.equal(getRangeBucketKey("today", "23"), "7");
  assert.equal(getRangeBucketKey("week", "2026-12-09"), "2026-12-09");
  assert.equal(getRangeBucketKey("month", "2026-12-09"), "w2");
  assert.equal(getRangeBucketKey("month", "2026-12-29"), "w5");
});

test("current key points at the bucket holding Lagos now", () => {
  const now = new Date("2026-12-12T10:30:00.000Z"); // Saturday 11:30 in Lagos
  assert.equal(getRangeCurrentKey("today", now), "3");
  assert.equal(getRangeCurrentKey("week", now), "2026-12-12");
  assert.equal(getRangeCurrentKey("month", now), "w2");
});
