import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyAccountTemplate } from "./email-templates.js";

test("email templates carry the Ownashop wordmark, not OjaHub", () => {
  const html = verifyAccountTemplate("123456");
  assert.match(html, /<title>Verify your email \| Ownashop<\/title>/);
  assert.match(html, /color:#15243a;">Ownashop<\/span>/);
  assert.doesNotMatch(html, /Oja\s*<[^>]*>\s*Hub/i);
  assert.doesNotMatch(html, /OjaHub/i);
});
