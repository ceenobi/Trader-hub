import assert from "node:assert/strict";
import test from "node:test";
import { buildProductImageUrls, getUploadErrorMessage } from "../config/upload.js";

test("extracts Cloudinary top-level error messages with status codes", () => {
  assert.equal(
    getUploadErrorMessage({
      message: "cloud_name is disabled",
      name: "Error",
      http_code: 401,
    }),
    "cloud_name is disabled (HTTP 401)",
  );
});

test("extracts nested and standard Error messages", () => {
  assert.equal(
    getUploadErrorMessage({ error: { message: "Invalid signature" } }),
    "Invalid signature",
  );
  assert.equal(getUploadErrorMessage(new Error("network down")), "network down");
});

test("product image URLs include auto format/quality and responsive widths", () => {
  const urls = buildProductImageUrls(
    "ownashop/products/507f1f77bcf86cd799439011/draft_123/0",
  );

  assert.ok(urls.url.includes("/f_auto/q_auto/"));
  for (const width of [480, 800, 1200, 1600]) {
    assert.ok(urls.srcSet.includes(`w_${width}`));
    assert.ok(urls.srcSet.includes(`${width}w`));
  }
  assert.ok(urls.thumbnailUrl.includes("c_fill,g_auto,h_112,w_112"));
  assert.ok(urls.thumbnailUrl.includes("/f_auto/q_auto/"));
});
