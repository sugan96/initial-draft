import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { buildHeaders, checkHeaders, inlineScriptHashes, pagePath } from "./csp-headers.mjs";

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

const page = (path, ...scripts) => ({ path, hashes: scripts.map(sha) });
const base = [page("/", "all()", "home()"), page("/404", "all()", "lost()")];
const policyLine = (hashes) => `  Content-Security-Policy: default-src 'self'; script-src 'self' ${hashes.sort().join(" ")}; object-src 'none'`;

test("serves each HTML file at the path Cloudflare uses", () => {
  assert.deepEqual(["index.html", "privacy.html", "404.html", "help/index.html", "help/pdf.html"].map(pagePath), ["/", "/privacy", "/404", "/help/", "/help/pdf"]);
});

test("the home and 404 pages share the policy of /*, every other page replaces it with its own", () => {
  const pages = [...base, page("/terms", "all()", "terms()", "all()")];
  const headers = buildHeaders(template, pages);
  assert.equal(headers, [
    "/*", policyLine([sha("all()"), sha("home()"), sha("lost()")]), "",
    "/terms", "  ! Content-Security-Policy", policyLine([sha("all()"), sha("terms()")]), "",
  ].join("\n"));
  checkHeaders(headers, pages);
});

test("keeps the other rules of the template", () => {
  const staging = "https://dev.example.com/*\n  X-Robots-Tag: noindex\n";
  const pages = [...base, page("/terms", "terms()")];
  const headers = buildHeaders(`${template}\n${staging}`, pages);
  assert.ok(headers.includes(staging));
  checkHeaders(headers, pages);
  // A policy in a rule for one host is a second policy on that host.
  assert.throws(() => checkHeaders(`${headers}\nhttps://dev.example.com/terms\n  Content-Security-Policy: default-src 'self'\n`, pages), /dev\.example\.com\/terms gets 2/);
});

test("fits more pages than one line could hold", () => {
  const pages = [...base, ...Array.from({ length: 98 }, (_, i) => page(`/p${i}`, "all()", `a${i}()`, `b${i}()`))];
  assert.ok(pages.flatMap((p) => p.hashes).join(" ").length > 2000);
  const headers = buildHeaders(template, pages);
  checkHeaders(headers, pages);
  assert.ok(Math.max(...headers.split("\n").map((l) => l.length)) < 400);
});

test("refuses a page without its hashes, without a policy or with two policies", () => {
  const terms = page("/terms", "terms()");
  const headers = buildHeaders(template, base);
  assert.throws(() => checkHeaders(headers, [...base, terms]), /\/terms is missing script hashes/);
  assert.throws(() => checkHeaders(headers.replace("/*", "/x/*"), base), /gets 0/);
  const joined = buildHeaders(template, [...base, terms]).replace("  ! Content-Security-Policy\n", "");
  assert.throws(() => checkHeaders(joined, [...base, terms]), /\/terms gets 2/);
  // "/" sorts before "/*", so it cannot remove the policy of "/*".
  assert.throws(() => checkHeaders(`${headers}\n/\n  ! Content-Security-Policy\n${policyLine(base[0].hashes)}\n`, base), /\/ gets 2/);
  assert.throws(() => checkHeaders(headers, [base[0]]), /no 404 page/);
});

test("refuses a bad template, a line over 2000 characters, over 100 rules and a repeated rule", () => {
  assert.throws(() => buildHeaders("/*\n", []), /exactly once/);
  assert.throws(() => buildHeaders(template + template, []), /exactly once/);
  const long = [...base, page("/long", ...Array.from({ length: 40 }, (_, i) => String(i)))];
  assert.throws(() => checkHeaders(buildHeaders(template, long), long), /allows 2000/);
  const many = [...base, ...Array.from({ length: 100 }, (_, i) => page(`/p${i}`, "all()"))];
  assert.throws(() => checkHeaders(buildHeaders(template, many), many), /101 rules, Cloudflare allows 100/);
  assert.throws(() => checkHeaders(`${buildHeaders(template, base)}\n/*\n  X-Test: 1\n`, base), /two rules for \/\*/);
});
