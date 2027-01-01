import assert from "node:assert/strict";
import { test } from "node:test";
import {
  googleProviderEnabled,
  resolveGoogleSocialProvider,
} from "./auth-providers.js";

test("Google OAuth requires both credentials and an inactive beta gate", () => {
  assert.equal(
    googleProviderEnabled({
      clientId: "test-client-id",
      clientSecret: "test-client-secret",
      betaAgreementEnabled: false,
    }),
    true,
  );
  assert.equal(
    googleProviderEnabled({
      clientId: "test-client-id",
      clientSecret: "test-client-secret",
      betaAgreementEnabled: true,
    }),
    false,
  );
  assert.equal(
    googleProviderEnabled({
      clientId: undefined,
      clientSecret: "test-client-secret",
      betaAgreementEnabled: false,
    }),
    false,
  );
  assert.equal(
    googleProviderEnabled({
      clientId: "test-client-id",
      clientSecret: undefined,
      betaAgreementEnabled: false,
    }),
    false,
  );
});

test("Google social provider config is omitted while the beta gate is active", () => {
  assert.deepEqual(
    resolveGoogleSocialProvider({
      clientId: "test-client-id",
      clientSecret: "test-client-secret",
      betaAgreementEnabled: false,
    }),
    {
      google: {
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        prompt: "select_account",
      },
    },
  );
  assert.deepEqual(
    resolveGoogleSocialProvider({
      clientId: "test-client-id",
      clientSecret: "test-client-secret",
      betaAgreementEnabled: true,
    }),
    {},
  );
  assert.deepEqual(
    resolveGoogleSocialProvider({
      clientId: undefined,
      clientSecret: undefined,
      betaAgreementEnabled: false,
    }),
    {},
  );
});
