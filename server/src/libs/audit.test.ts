import assert from "node:assert/strict";
import test from "node:test";
import {
  actionsForGroup,
  buildAuditFilter,
  isEmptyRange,
  sanitizeMetadata,
  truncate,
} from "./audit.js";
import { listAuditQuerySchema } from "./validations.js";
import {
  AUDIT_ACTIONS,
  AUDIT_GROUP_IDS,
  AUDIT_GROUPS,
  type AuditAction,
} from "../types/audit.js";

test("every audit action belongs to exactly one group", () => {
  const seen = new Map<AuditAction, string>();

  for (const group of AUDIT_GROUP_IDS) {
    for (const action of AUDIT_GROUPS[group]) {
      const previous = seen.get(action);
      assert.equal(
        previous,
        undefined,
        `${action} is in both ${previous} and ${group}`,
      );
      seen.set(action, group);
    }
  }

  // A new action added to the enum but forgotten in a group would otherwise be
  // invisible to every filter in the UI.
  assert.deepEqual(
    [...seen.keys()].sort(),
    [...AUDIT_ACTIONS].sort(),
    "AUDIT_ACTIONS and AUDIT_GROUPS disagree",
  );
});

test("group filter expands to its actions, never to everything", () => {
  assert.deepEqual(buildAuditFilter({ group: "access" }), {
    action: { $in: [...actionsForGroup("access")] },
  });
});

test("an action filter wins over a group filter", () => {
  assert.deepEqual(buildAuditFilter({ action: "signin", group: "money" }), {
    action: "signin",
  });
});

test("buildAuditFilter never sets tenant scope", () => {
  const filter = buildAuditFilter({
    group: "auth",
    actorId: "507f1f77bcf86cd799439011",
    from: new Date("2026-01-01T00:00:00Z"),
    to: new Date("2026-02-01T00:00:00Z"),
  });

  assert.equal("tenantId" in filter, false);
  assert.deepEqual(filter.actorId, "507f1f77bcf86cd799439011");
  assert.deepEqual(filter.createdAt, {
    $gte: new Date("2026-01-01T00:00:00Z"),
    $lte: new Date("2026-02-01T00:00:00Z"),
  });
});

test("an inverted date range is recognised as empty", () => {
  const from = new Date("2026-02-01T00:00:00Z");
  const to = new Date("2026-01-01T00:00:00Z");

  assert.equal(isEmptyRange(from, to), true);
  assert.equal(isEmptyRange(to, from), false);
  assert.equal(isEmptyRange(undefined, from), false);
});

test("metadata keeps primitives and drops everything else", () => {
  assert.deepEqual(
    sanitizeMetadata({
      from: 250_000,
      to: 300_000,
      currency: "NGN",
      overridden: true,
      cleared: null,
      // These are the shapes that would smuggle a request body in.
      body: { password: "secret" },
      tags: ["a", "b"],
      recipient: undefined,
    }),
    {
      from: 250_000,
      to: 300_000,
      currency: "NGN",
      overridden: true,
      cleared: null,
    },
  );

  assert.equal(sanitizeMetadata(undefined), undefined);
  assert.equal(sanitizeMetadata(["a"]), undefined);
  assert.equal(sanitizeMetadata({ nested: { a: 1 } }), undefined);
  assert.equal(sanitizeMetadata({ notFinite: Number.NaN }), undefined);
});

test("metadata is capped in both key count and string length", () => {
  const wide = Object.fromEntries(
    Array.from({ length: 30 }, (_, index) => [`key${index}`, index]),
  );
  assert.equal(Object.keys(sanitizeMetadata(wide) ?? {}).length, 12);

  const long = sanitizeMetadata({ note: "x".repeat(500) });
  assert.equal(long?.note.length, 200);
  assert.ok(String(long?.note).endsWith("…"));
});

test("truncate leaves short strings alone and marks what it cuts", () => {
  assert.equal(truncate("short", 10), "short");
  assert.equal(truncate("abcdefghij", 5), "abcd…");
});

test("the list query is strict and bounded", () => {
  const parsed = listAuditQuerySchema.parse({});
  assert.equal(parsed.page, 1);
  assert.equal(parsed.limit, 20);

  assert.throws(() => listAuditQuerySchema.parse({ limit: 101 }));
  assert.throws(() => listAuditQuerySchema.parse({ tenantId: "someone-else" }));
  assert.throws(() => listAuditQuerySchema.parse({ action: "made_up" }));
  assert.throws(() => listAuditQuerySchema.parse({ group: "everything" }));
  assert.throws(() =>
    listAuditQuerySchema.parse({ from: "2026-02-01", to: "2026-01-01" }),
  );
});
