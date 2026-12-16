import assert from "node:assert/strict";
import test from "node:test";
import type { Request } from "express";
import { clientIpFromHeaders, clientIpFromRequest } from "./client-ip.js";

const headers = (entries: Record<string, string>): Headers =>
  new Headers(entries);

test("the edge header wins because only it cannot be forged", () => {
  assert.equal(
    clientIpFromHeaders(
      headers({
        "cf-connecting-ip": "198.51.100.7",
        "true-client-ip": "198.51.100.8",
        "x-forwarded-for": "203.0.113.9, 10.9.8.7",
      }),
    ),
    "198.51.100.7",
  );

  assert.equal(
    clientIpFromHeaders(
      headers({
        "true-client-ip": "198.51.100.8",
        "x-forwarded-for": "203.0.113.9",
      }),
    ),
    "198.51.100.8",
  );
});

test("without an edge header the rightmost hop is used, not the spoofable left one", () => {
  assert.equal(
    clientIpFromHeaders(
      headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.9, 10.9.8.7" }),
    ),
    "10.9.8.7",
  );
});

test("no headers means no address, rather than a made-up one", () => {
  assert.equal(clientIpFromHeaders(headers({})), undefined);
  assert.equal(
    clientIpFromHeaders(headers({ "x-forwarded-for": "  ,  " })),
    undefined,
  );
});

test("an Express request falls back to req.ip when the proxy headers are absent", () => {
  const withEdges = {
    headers: {
      "cf-connecting-ip": "198.51.100.7",
      "x-forwarded-for": "203.0.113.9",
    },
    ip: "10.0.0.1",
  } as unknown as Request;
  assert.equal(clientIpFromRequest(withEdges), "198.51.100.7");

  const bare = { headers: {}, ip: "127.0.0.1" } as unknown as Request;
  assert.equal(clientIpFromRequest(bare), "127.0.0.1");
});
