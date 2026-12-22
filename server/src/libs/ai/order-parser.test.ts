import assert from "node:assert/strict";
import test from "node:test";
import {
  adjustScoreForUnit,
  buildOrderExtractionPrompt,
  buildOrderImagePrompt,
  normalizeName,
  normalizeSellingUnit,
  orderExtractionSchema,
  parseOrderExtraction,
  phoneTail,
  scoreNameMatch,
} from "./order-parser.js";
import { fixtureExtraction, orderFixtures } from "./order-fixtures.js";

test("the extraction contract accepts fixtures and rejects malformed output", () => {
  for (const fixture of orderFixtures) {
    const parsed = orderExtractionSchema.safeParse(fixtureExtraction(fixture));
    assert.ok(parsed.success, `${fixture.name} should parse`);
    assert.ok(parsed.data.customer, "customer defaults to an object");
  }

  assert.equal(parseOrderExtraction({ items: [] }), null, "no lines");
  assert.equal(
    parseOrderExtraction({
      items: [{ rawName: "rice", quantity: -1 }],
    }),
    null,
    "negative quantity",
  );
  assert.equal(
    parseOrderExtraction({
      items: [{ rawName: "rice", quantity: 1.5 }],
    }),
    null,
    "fractional quantity",
  );
  assert.equal(parseOrderExtraction("not json"), null);
});

test("normalizeName is case, punctuation and accent insensitive", () => {
  assert.equal(normalizeName("  Peak  MILK, Powder! "), "peak milk powder");
  assert.equal(normalizeName("Ókafọr"), "okafor");
  assert.equal(normalizeName("---"), "");
});

test("scoring bands: exact, prefix, token overlap, unrelated", () => {
  assert.equal(scoreNameMatch("Peak Milk", "peak milk"), 1);
  assert.equal(scoreNameMatch("indomie", "Indomie Instant Noodles"), 0.9);
  assert.equal(
    scoreNameMatch("Peak Milk Powder", "Peak Milk"),
    0.9,
    "either direction of prefix",
  );

  const overlap = scoreNameMatch("indomie noodles", "Indomie Instant Noodles");
  assert.ok(overlap > 0.4 && overlap < 0.85, `overlap was ${overlap}`);

  const vague = scoreNameMatch("rice", "Royal Stallion Rice 50kg");
  assert.ok(vague > 0 && vague < 0.6, `a single generic word stays weak (${vague})`);

  assert.equal(scoreNameMatch("cement", "Indomie Instant Noodles"), 0);
  assert.equal(scoreNameMatch("", "rice"), 0);
});

test("units map to the catalogue enum and only boost an agreeing product", () => {
  assert.equal(normalizeSellingUnit("cartons"), "carton");
  assert.equal(normalizeSellingUnit("Bags"), "bag");
  assert.equal(normalizeSellingUnit("pcs"), "piece");
  assert.equal(normalizeSellingUnit("truck"), undefined);

  assert.ok(adjustScoreForUnit(0.5, "carton", "carton") > 0.5);
  assert.equal(adjustScoreForUnit(0.5, "carton", "bag"), 0.5);
  assert.equal(adjustScoreForUnit(0.5, undefined, "bag"), 0.5);
  assert.equal(adjustScoreForUnit(1, "carton", "carton"), 1, "never above 1");
});

test("phone tails compare local and international forms", () => {
  assert.equal(phoneTail("+234 801 112 2233"), phoneTail("08011122233"));
  assert.equal(phoneTail("0801-112-2233"), "8011122233");
  assert.notEqual(phoneTail("08011122233"), phoneTail("08011122234"));
});

test("the prompt carries the message and the exact JSON shape", () => {
  const prompt = buildOrderExtractionPrompt('3 carton indomie for "Mama Ngozi"');
  assert.ok(prompt.includes("3 carton indomie"));
  assert.ok(prompt.includes('"items"'));
  assert.ok(prompt.includes('"rawName"'));
  assert.ok(prompt.includes("Never invent"));

  // The photo prompt shares the same contract rules.
  const imagePrompt = buildOrderImagePrompt();
  assert.ok(imagePrompt.includes('"items"'));
  assert.ok(imagePrompt.includes("Never invent"));
  assert.ok(imagePrompt.includes("unreadable"));
});
