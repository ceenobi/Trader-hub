import assert from "node:assert/strict";
import { test } from "node:test";
import { numericSummary } from "./cron-heartbeat.js";

test("numericSummary keeps finite numbers from shallow plain objects", () => {
  const summary = numericSummary({
    processed: 12,
    nested: { sent: 3, skipped: 0 },
    deeper: { level2: { level3: { tooDeep: 9 } } },
    flag: true,
    label: "not-a-number",
    list: [1, 2, 3],
    missing: null,
    infinite: Number.POSITIVE_INFINITY,
    notANumber: Number.NaN,
  });

  assert.equal(summary.processed, 12);
  assert.equal(summary.sent, 3);
  assert.equal(summary.skipped, 0);
  assert.equal(summary.tooDeep, undefined);
  assert.equal(summary.flag, undefined);
  assert.equal(summary.label, undefined);
  assert.equal(summary.list, undefined);
  assert.equal(summary.missing, undefined);
  assert.equal(summary.infinite, undefined);
  assert.equal(summary.notANumber, undefined);
});

test("numericSummary never returns more than ten keys", () => {
  const input: Record<string, number> = {};
  for (let index = 0; index < 25; index += 1) input[`key${index}`] = index;
  const summary = numericSummary(input);
  assert.equal(Object.keys(summary).length, 10);
});

test("numericSummary tolerates non-objects", () => {
  assert.deepEqual(numericSummary(null), {});
  assert.deepEqual(numericSummary(undefined), {});
  assert.deepEqual(numericSummary(5), {});
  assert.deepEqual(numericSummary([1, 2]), {});
});
