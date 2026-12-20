import assert from "node:assert/strict";
import test from "node:test";
import { normalizeEmail, planEmailNormalization } from "./email-normalize.js";

test("normalizeEmail trims and lowercases", () => {
  assert.equal(normalizeEmail("  Ada@Example.COM "), "ada@example.com");
  assert.equal(normalizeEmail("ada@example.com"), "ada@example.com");
});

test("email backfill only touches legacy mixed-case rows", () => {
  const plan = planEmailNormalization([
    { id: "1", email: "ada@example.com" },
    { id: "2", email: "Bola@Example.com" },
    { id: "3", email: " chidi@example.com " },
  ]);

  assert.equal(plan.unchanged, 1);
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.updates, [
    { id: "2", from: "Bola@Example.com", to: "bola@example.com" },
    { id: "3", from: " chidi@example.com ", to: "chidi@example.com" },
  ]);
});

test("email backfill reports case duplicates instead of merging accounts", () => {
  const plan = planEmailNormalization([
    { id: "1", email: "ada@example.com" },
    { id: "2", email: "Ada@Example.com" },
    { id: "3", email: "ADA@example.com" },
  ]);

  assert.equal(plan.unchanged, 1);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.conflicts, [
    {
      id: "2",
      from: "Ada@Example.com",
      to: "ada@example.com",
      existingId: "1",
    },
    {
      id: "3",
      from: "ADA@example.com",
      to: "ada@example.com",
      existingId: "1",
    },
  ]);
});

test("email backfill keeps one of two mixed-case duplicates and flags the rest", () => {
  const plan = planEmailNormalization([
    { id: "1", email: "Ada@Example.com" },
    { id: "2", email: "ada@example.com" },
  ]);

  assert.equal(plan.unchanged, 1);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.conflicts, [
    {
      id: "1",
      from: "Ada@Example.com",
      to: "ada@example.com",
      existingId: "2",
    },
  ]);

  const onlyMixed = planEmailNormalization([
    { id: "1", email: "Ada@Example.com" },
    { id: "2", email: "ADA@Example.com" },
  ]);
  assert.deepEqual(onlyMixed.updates, [
    { id: "1", from: "Ada@Example.com", to: "ada@example.com" },
  ]);
  assert.deepEqual(onlyMixed.conflicts, [
    {
      id: "2",
      from: "ADA@Example.com",
      to: "ada@example.com",
      existingId: "1",
    },
  ]);
});
