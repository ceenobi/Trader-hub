import assert from "node:assert/strict";
import test from "node:test";
import {
  createUpstashVectorIndex,
  tenantVectorNamespace,
  VectorIndexError,
} from "./vector.js";

type RecordedCall = { url: string; init?: RequestInit };

const fakeFetch = (respond: (call: RecordedCall) => Response) => {
  const calls: RecordedCall[] = [];
  const fetchImpl = async (input: string | URL, init?: RequestInit) => {
    const call = { url: String(input), init };
    calls.push(call);
    return respond(call);
  };
  return { fetchImpl, calls };
};

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

test("upsert, query and delete use the documented REST shapes", async () => {
  const { fetchImpl, calls } = fakeFetch(() =>
    jsonResponse({ result: [{ id: "product:1", score: 0.91, metadata: { entityId: "1" } }] }),
  );
  const index = createUpstashVectorIndex({
    fetchImpl,
    url: "https://vector.example/",
    token: "test-token",
  });

  await index.upsert("tenant-a", [
    { id: "product:1", data: "Rice 50kg", metadata: { kind: "product" } },
  ]);
  assert.equal(calls[0].url, "https://vector.example/upsert-data/tenant-a");
  assert.equal(calls[0].init?.method, "POST");
  assert.equal(
    (calls[0].init?.headers as Record<string, string>).Authorization,
    "Bearer test-token",
  );
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), [
    { id: "product:1", data: "Rice 50kg", metadata: { kind: "product" } },
  ]);

  const rows = await index.query("tenant-a", "rice", 5);
  assert.deepEqual(rows, [
    { id: "product:1", score: 0.91, metadata: { entityId: "1" } },
  ]);
  assert.equal(calls[1].url, "https://vector.example/query-data/tenant-a");
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), {
    data: "rice",
    topK: 5,
    includeMetadata: true,
  });

  await index.deleteIds("tenant-a", ["product:1"]);
  assert.equal(calls[2].url, "https://vector.example/delete/tenant-a");
  assert.equal(calls[2].init?.method, "DELETE");
  assert.deepEqual(JSON.parse(String(calls[2].init?.body)), {
    ids: ["product:1"],
  });
});

test("a bare array response is accepted as well as the result envelope", async () => {
  const { fetchImpl } = fakeFetch(() =>
    jsonResponse([{ id: "customer:9", score: 0.5 }]),
  );
  const index = createUpstashVectorIndex({
    fetchImpl,
    url: "https://vector.example",
    token: "test-token",
  });
  assert.deepEqual(await index.query("tenant-a", "ngozi", 3), [
    { id: "customer:9", score: 0.5 },
  ]);
});

test("non-ok responses throw with the status", async () => {
  const { fetchImpl } = fakeFetch(() => new Response("nope", { status: 500 }));
  const index = createUpstashVectorIndex({
    fetchImpl,
    url: "https://vector.example",
    token: "test-token",
  });
  await assert.rejects(
    () => index.query("tenant-a", "rice", 5),
    (error: unknown) =>
      error instanceof VectorIndexError && error.status === 500,
  );
});

test("deleting an already-missing namespace is a no-op", async () => {
  const { fetchImpl } = fakeFetch(() => new Response("", { status: 404 }));
  const index = createUpstashVectorIndex({
    fetchImpl,
    url: "https://vector.example",
    token: "test-token",
  });
  await index.deleteNamespace("tenant-a");
});

test("missing configuration fails instead of calling out", async () => {
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse({}));
  const index = createUpstashVectorIndex({ fetchImpl, url: "", token: "" });
  await assert.rejects(
    () => index.query("tenant-a", "rice", 5),
    (error: unknown) =>
      error instanceof VectorIndexError && error.status === 503,
  );
  assert.equal(calls.length, 0);
});

test("each tenant gets its own namespace", () => {
  assert.equal(tenantVectorNamespace("abc"), "tenant-abc");
  assert.notEqual(tenantVectorNamespace("abc"), tenantVectorNamespace("def"));
});
