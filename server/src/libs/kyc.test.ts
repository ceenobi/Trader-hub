import assert from "node:assert/strict";
import { test } from "node:test";
import {
  KYC_TIER_1_THRESHOLD_KOBO,
  KYC_TIER_1_WARNING_KOBO,
  compareDateOfBirth,
  isOnlineCollectionsCapped,
  maskIdLast4,
  namesMatch,
  normalizeDateOfBirth,
  shouldWarnOnlineCollections,
} from "./kyc.js";

test("Tier 1 threshold, warning and cap rules", () => {
  assert.equal(KYC_TIER_1_THRESHOLD_KOBO, 2_500_000_000);
  assert.equal(KYC_TIER_1_WARNING_KOBO, 2_000_000_000);

  const fresh = { onlineCollectionsKobo: 0, verificationTier: 0 };

  // A checkout that would carry an unverified business past ₦25m is capped.
  assert.equal(
    isOnlineCollectionsCapped(fresh, KYC_TIER_1_THRESHOLD_KOBO + 1),
    true,
  );
  // A checkout landing exactly on the cap is still allowed once; the next
  // checkout is blocked because the business is already at the cap.
  assert.equal(
    isOnlineCollectionsCapped(fresh, KYC_TIER_1_THRESHOLD_KOBO),
    false,
  );
  assert.equal(
    isOnlineCollectionsCapped(
      { onlineCollectionsKobo: KYC_TIER_1_THRESHOLD_KOBO, verificationTier: 0 },
      0,
    ),
    true,
  );
  assert.equal(
    isOnlineCollectionsCapped(
      { onlineCollectionsKobo: KYC_TIER_1_WARNING_KOBO, verificationTier: 0 },
      500_000_000,
    ),
    false,
  );
  // Tier 1 lifts the v1 cap (Tier 2 is deferred).
  assert.equal(
    isOnlineCollectionsCapped(
      { onlineCollectionsKobo: KYC_TIER_1_THRESHOLD_KOBO, verificationTier: 1 },
      1_000_000_000,
    ),
    false,
  );

  // 80% warning only applies to unverified businesses.
  assert.equal(shouldWarnOnlineCollections(fresh), false);
  assert.equal(
    shouldWarnOnlineCollections({
      onlineCollectionsKobo: KYC_TIER_1_WARNING_KOBO - 1,
      verificationTier: 0,
    }),
    false,
  );
  assert.equal(
    shouldWarnOnlineCollections({
      onlineCollectionsKobo: KYC_TIER_1_WARNING_KOBO,
      verificationTier: 0,
    }),
    true,
  );
  assert.equal(
    shouldWarnOnlineCollections({
      onlineCollectionsKobo: 3_000_000_000,
      verificationTier: 1,
    }),
    false,
  );
});

test("ID masking keeps only the last four digits", () => {
  assert.equal(maskIdLast4("12345678901"), "8901");
  assert.equal(maskIdLast4("12-345-678-901"), "8901");
  assert.equal(maskIdLast4("12345678"), "5678");
});

test("names match across accents, punctuation and ordering", () => {
  assert.equal(namesMatch("Adéyẹmí Okonkwo", ["OKONKWO", "Adeyemi"]), true);
  assert.equal(
    namesMatch("Chika Obi Nwosu", ["Nwosu", "Chika", "Obi"]),
    true,
  );
  // Extra provider names are fine; a typed part missing is not.
  assert.equal(namesMatch("Chika Obi", ["Chika", "Obi", "Nwosu"]), true);
  assert.equal(namesMatch("Chika Obi Nwosu", ["Chika", "Obi"]), false);
  assert.equal(namesMatch("", ["Chika", "Obi"]), false);
  assert.equal(namesMatch("Chika Obi", []), false);
});

test("dates of birth normalize from provider formats and compare by day", () => {
  assert.equal(normalizeDateOfBirth("11-May-2004"), "2004-05-11");
  assert.equal(normalizeDateOfBirth("11-05-2004"), "2004-05-11");
  assert.equal(normalizeDateOfBirth("2004-05-11"), "2004-05-11");
  assert.equal(normalizeDateOfBirth("31-Feb-2004"), null);
  assert.equal(normalizeDateOfBirth(""), null);
  assert.equal(normalizeDateOfBirth(null), null);

  assert.equal(compareDateOfBirth("2004-05-11", "11-May-2004"), "match");
  assert.equal(compareDateOfBirth("2004-05-11", "11-05-2004"), "match");
  assert.equal(compareDateOfBirth("2004-05-11", "12-05-2004"), "mismatch");
  assert.equal(compareDateOfBirth("2004-05-11", null), "unknown");
});
