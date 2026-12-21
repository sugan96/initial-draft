import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { fillHeaders, inlineScriptHashes, missingHashes } from "./csp-headers.mjs";

const sha = (text) => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;
const template = "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self' SCRIPT_HASHES; object-src 'none'\n";

test("hashes inline scripts as the browser sees them and skips external ones", () => {
  const html = `<script src="/a.js" async=""></script><script id="x">a()</script><script>b("é")\r\n</script>`;
  assert.deepEqual(inlineScriptHashes(html), [sha("a()"), sha('b("é")\n')]);
});

test("refuses inline event handlers, javascript: URLs and scripts it cannot parse", () => {
  assert.throws(() => inlineScriptHashes(`<img src="x" onerror="a()">`), /event handler/);
  assert.throws(() => inlineScriptHashes(`<a href="javascript:a()">x</a>`), /javascript:/);
  assert.throws(() => inlineScriptHashes(`<script>a()`), /could not be parsed/);
  assert.throws(() => inlineScriptHashes(`<script src="/a.js">a()</script>`), /both src/);
});

test("fills the policy and the check passes only when every hash is listed", () => {
  const hashes = [sha("a()"), sha("b()"), sha("a()")];
  const headers = fillHeaders(template, hashes);
  assert.deepEqual(missingHashes(headers, hashes), []);
  assert.deepEqual(missingHashes(headers, [sha("c()")]), [sha("c()")]);
  assert.deepEqual(missingHashes(template.replace("SCRIPT_HASHES", ""), hashes), [sha("a()"), sha("b()")]);
});

test("refuses a template without exactly one placeholder or with a line over 2000 characters", () => {
  assert.throws(() => fillHeaders("/*\n", []), /exactly once/);
  assert.throws(() => fillHeaders(template, Array.from({ length: 40 }, (_, i) => sha(String(i)))), /2000/);
});
