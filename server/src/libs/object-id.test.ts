import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { idVariants } from "./object-id.js";

/**
 * These guard a bug that made account deletion impossible in production:
 * `authDb` is the raw driver, so it does not cast a string `userId` to the
 * ObjectId Better Auth stores. A filter built from the string matched no
 * document, the credential lookup returned null, and `DELETE /v1/auth/account`
 * answered "Password is incorrect." for every account.
 */

test("a valid hex id matches both the string and the ObjectId form", () => {
  const id = new Types.ObjectId().toString();
  const variants = idVariants(id);

  assert.equal(variants.length, 2);
  assert.equal(variants[0], id);
  assert.ok(variants[1] instanceof Types.ObjectId);
  assert.equal(variants[1].toString(), id);
});

test("a non-hex id is passed through unchanged rather than throwing", () => {
  assert.deepEqual(idVariants("not-an-id"), ["not-an-id"]);
  assert.deepEqual(idVariants(""), [""]);
});

test("the variants are usable in a raw $in filter", () => {
  const id = new Types.ObjectId().toString();
  const filter = { $in: idVariants(id) };

  // Mixed types are what the driver needs; MongoDB matches either one.
  assert.ok(filter.$in.includes(id));
  assert.ok(filter.$in.some((value) => value instanceof Types.ObjectId));
});
