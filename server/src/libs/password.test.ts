import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcrypt";
import {
  PASSWORD_SALT_ROUNDS,
  hashPassword,
  passwordNeedsRehash,
  verifyPassword,
} from "./password.js";

test("new password hashes use the current work factor and verify", async () => {
  const password = "correct horse battery staple";
  const hash = await hashPassword(password);

  assert.equal(bcrypt.getRounds(hash), PASSWORD_SALT_ROUNDS);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword("wrong password", hash), false);
  assert.equal(passwordNeedsRehash(hash), false);
});

test("legacy cost-10 hashes are flagged for a transparent rehash", async () => {
  const legacyHash = await bcrypt.hash("legacy-password", 10);

  assert.equal(passwordNeedsRehash(legacyHash), true);
  assert.equal(await verifyPassword("legacy-password", legacyHash), true);
});

test("a malformed hash is never treated as needing a rehash", () => {
  assert.equal(passwordNeedsRehash("not-a-bcrypt-hash"), false);
});
