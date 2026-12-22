// Runs after `next build` (docs/0002-storage-byos.md decision 5).
// Next's static export has inline scripts, so script-src lists their SHA-256 hashes.
// Reads every HTML file in out/ and writes one policy per page into out/_headers
// (copied there from public/_headers), then checks the result.
// Fails the build when a page has something the policy cannot allow.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const PLACEHOLDER = "SCRIPT_HASHES";
// Cloudflare: "You may define up to 100 header rules. Each line in the `_headers` file has a 2,000 character limit."
const MAX_RULES = 100;
const MAX_LINE = 2000;
// These pages use the policy of the `/*` rule. The 404 page is the answer for any unknown path. The home page cannot
// have its own rule: Cloudflare runs rules in byte order, so `/` runs before `/*` and cannot remove its policy.
const SHARED = ["/", "/404"];
const CSP = "content-security-policy";

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;

// Returns the hash sources for the inline scripts of one HTML page.
// Throws on anything that cannot be hashed safely.
export function inlineScriptHashes(html, file = "page") {
  const opened = (html.match(/<script\b/gi) ?? []).length;
  const hashes = [];
  let found = 0;
  for (const [, attrs, body] of html.matchAll(SCRIPT)) {
    found++;
    if (/\bsrc\s*=/i.test(attrs)) {
      if (body.trim()) throw new Error(`${file}: a script has both src and inline content`);
      continue;
    }
    // The HTML parser turns CRLF and CR into LF before the browser hashes the text.
    const text = body.replace(/\r\n?/g, "\n");
    hashes.push(`'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`);
  }
  if (found !== opened) throw new Error(`${file}: ${opened - found} script element(s) could not be parsed`);

  const rest = html.replace(SCRIPT, "");
  const handler = rest.match(/[\s"'/]on[a-z]+\s*=/i);
  if (handler) throw new Error(`${file}: inline event handler "${handler[0].trim()}" is not allowed by the policy`);
  if (/javascript:/i.test(rest)) throw new Error(`${file}: a javascript: URL is not allowed by the policy`);
  return hashes;
}

// The path Cloudflare serves an HTML file at (html_handling "auto-trailing-slash"): privacy.html at /privacy.
export function pagePath(file) {
  return `/${file.replaceAll("\\", "/").replace(/\.html$/, "").replace(/(^|\/)index$/, "$1")}`;
}

// Fills the policy of the `/*` rule and adds a rule for every other page. `pages`: [{ path, hashes }].
export function buildHeaders(template, pages) {
  if (template.split(PLACEHOLDER).length !== 2) throw new Error(`_headers must contain ${PLACEHOLDER} exactly once`);
  const line = template.split("\n").find((l) => l.includes(PLACEHOLDER));
  const policy = (hashes) => line.replace(PLACEHOLDER, [...new Set(hashes)].sort().join(" "));
  const shared = pages.filter((p) => SHARED.includes(p.path)).flatMap((p) => p.hashes);
  const rules = pages.filter((p) => !SHARED.includes(p.path)).map((p) => `${p.path}\n  ! Content-Security-Policy\n${policy(p.hashes)}\n`);
  return [template.replace(line, policy(shared)).trimEnd() + "\n", ...rules].join("\n");
}

function parseRules(headers) {
  const rules = [];
  for (const line of headers.split("\n").map((l) => l.trim())) {
    if (!line || line.startsWith("#")) continue;
    if (/^(\/|https:\/\/)/.test(line)) rules.push({ pattern: line, unset: [], set: [] });
    else if (line.startsWith("! ")) rules.at(-1).unset.push(line.slice(2).trim().toLowerCase());
    else rules.at(-1).set.push([line.slice(0, line.indexOf(":")).trim().toLowerCase(), line.slice(line.indexOf(":") + 1).trim()]);
  }
  return rules;
}

function matches(pattern, host, path) {
  const source = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*").replace(/:[A-Za-z]\w*/g, "[^/]+");
  return new RegExp(`^${source}$`).test(pattern.startsWith("/") ? path : `https://${host}${path}`);
}

// The policies a browser gets for a path, worked out as Cloudflare does: rules in byte order, "!" before the
// values of the same rule, values of several rules joined with a comma (which makes several policies).
function policiesFor(rules, host, path) {
  let policies = [];
  for (const rule of rules.toSorted((a, b) => Buffer.compare(Buffer.from(a.pattern), Buffer.from(b.pattern)))) {
    if (!matches(rule.pattern, host, path)) continue;
    if (rule.unset.includes(CSP)) policies = [];
    policies.push(...rule.set.filter(([name]) => name === CSP).flatMap(([, value]) => value.split(",")));
  }
  return policies;
}

// Independent check of the finished file. Throws unless every page and an unknown path get exactly one policy
// that lists all their hashes, and the file is inside Cloudflare's limits.
export function checkHeaders(headers, pages) {
  for (const line of headers.split("\n")) {
    if (line.length > MAX_LINE) throw new Error(`_headers line is ${line.length} characters, Cloudflare allows ${MAX_LINE}`);
  }
  const rules = parseRules(headers);
  if (rules.length > MAX_RULES) throw new Error(`_headers has ${rules.length} rules, Cloudflare allows ${MAX_RULES}`);
  const patterns = rules.map((r) => r.pattern);
  const twice = patterns.find((p, i) => patterns.indexOf(p) !== i);
  if (twice) throw new Error(`_headers has two rules for ${twice}`);

  const notFound = pages.find((p) => p.path === "/404");
  if (!notFound) throw new Error("there is no 404 page");
  // Any host, and every host that has rules of its own.
  const hosts = ["any.example", ...patterns.filter((p) => !p.startsWith("/")).map((p) => p.split("/")[2])];
  for (const host of new Set(hosts)) {
    for (const { path, hashes } of [...pages, { path: "/no/such/page", hashes: notFound.hashes }]) {
      const policies = policiesFor(rules, host, path);
      if (policies.length !== 1) throw new Error(`${host}${path} gets ${policies.length} Content-Security-Policy headers instead of 1`);
      const scriptSrc = policies[0].split(";").map((d) => d.trim().split(/\s+/)).find((d) => d[0] === "script-src") ?? [];
      const missing = hashes.filter((h) => !scriptSrc.includes(h));
      if (missing.length) throw new Error(`the policy of ${host}${path} is missing script hashes: ${missing.join(" ")}`);
    }
  }
}

function main() {
  const out = fileURLToPath(new URL("../out", import.meta.url));
  const files = readdirSync(out, { recursive: true }).filter((name) => name.endsWith(".html")).sort();
  if (files.length === 0) throw new Error("no HTML files in out/; run next build first");
  const pages = files.map((f) => ({ path: pagePath(f), hashes: inlineScriptHashes(readFileSync(join(out, f), "utf8"), f) }));
  const path = join(out, "_headers");
  writeFileSync(path, buildHeaders(readFileSync(path, "utf8"), pages));
  const headers = readFileSync(path, "utf8");
  checkHeaders(headers, pages);
  const longest = Math.max(...headers.split("\n").map((l) => l.length));
  console.log(`csp: policies for ${files.length} HTML files, ${parseRules(headers).length} of ${MAX_RULES} rules, longest line ${longest} of ${MAX_LINE} characters`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`csp: ${error.message}`);
    process.exit(1);
  }
}
