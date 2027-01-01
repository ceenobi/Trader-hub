import assert from "node:assert/strict";
import { test } from "node:test";
import {
  acceptsActiveVersion,
  BETA_AGREEMENT_DOCUMENTS,
  betaAgreementEnabled,
  resolveBetaAgreement,
  type BetaAgreementDocument,
} from "./beta-agreement.js";

// Test-only fixture. Never export fixture copy through the production catalog.
const fixture: BetaAgreementDocument = {
  version: "fixture-v1",
  effectiveDate: "2027-01-01",
  title: "Fixture Beta Agreement",
  sections: [
    {
      heading: "Test section",
      paragraphs: ["Fixture paragraph for unit tests only."],
    },
  ],
};
const fixtureCatalog = { [fixture.version]: fixture };

test("unset or empty beta agreement version disables the gate", () => {
  assert.deepEqual(resolveBetaAgreement(undefined), { enabled: false });
  assert.deepEqual(resolveBetaAgreement(""), { enabled: false });
  assert.deepEqual(resolveBetaAgreement("   "), { enabled: false });
  assert.equal(betaAgreementEnabled(undefined), false);
  assert.equal(betaAgreementEnabled("", fixtureCatalog), false);
});

test("matching approved catalog entry returns the immutable document shape", () => {
  const active = resolveBetaAgreement("fixture-v1", fixtureCatalog);
  assert.deepEqual(active, { enabled: true, ...fixture });
  assert.equal(betaAgreementEnabled("fixture-v1", fixtureCatalog), true);
});

test("configured version without a catalog entry throws a startup error", () => {
  assert.throws(
    () => resolveBetaAgreement("missing-v1", fixtureCatalog),
    /no approved beta agreement document exists/i,
  );
  assert.throws(
    () => resolveBetaAgreement("missing-v1", BETA_AGREEMENT_DOCUMENTS),
    /no approved beta agreement document exists/i,
  );
  assert.throws(() => betaAgreementEnabled("missing-v1", fixtureCatalog));
});

test("catalog entry whose version does not match its key is rejected", () => {
  const mismatched = {
    "fixture-v1": { ...fixture, version: "other-v1" },
  };
  assert.throws(
    () => resolveBetaAgreement("fixture-v1", mismatched),
    /mismatched version/i,
  );
});

test("accepting a version requires exact trimmed equality only while active", () => {
  const disabled = resolveBetaAgreement(undefined);
  assert.equal(acceptsActiveVersion(disabled, undefined), true);
  assert.equal(acceptsActiveVersion(disabled, "anything"), true);

  const active = resolveBetaAgreement("fixture-v1", fixtureCatalog);
  assert.equal(acceptsActiveVersion(active, "fixture-v1"), true);
  assert.equal(acceptsActiveVersion(active, "  fixture-v1  "), true);
  assert.equal(acceptsActiveVersion(active, "fixture-v2"), false);
  assert.equal(acceptsActiveVersion(active, "Fixture-V1"), false);
  assert.equal(acceptsActiveVersion(active, ""), false);
  assert.equal(acceptsActiveVersion(active, undefined), false);
});

test("the shipped production catalog is empty", () => {
  assert.equal(Object.keys(BETA_AGREEMENT_DOCUMENTS).length, 0);
  assert.equal(JSON.stringify(BETA_AGREEMENT_DOCUMENTS), "{}");
});
