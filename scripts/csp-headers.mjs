// Runs after `next build` (docs/0002-storage-byos.md decision 5).
// Next's static export has inline scripts, so script-src lists their SHA-256 hashes.
// Reads every HTML file in out/, puts the hashes in place of SCRIPT_HASHES in
// out/_headers (copied there from public/_headers), then checks the result.
// Fails the build when a page has something the policy cannot allow.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const PLACEHOLDER = "SCRIPT_HASHES";
// Cloudflare: "Each line in the `_headers` file has a 2,000 character limit."
const MAX_LINE = 2000;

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

// Fills the placeholder. Throws if the template is not as expected or a line is too long.
export function fillHeaders(template, hashes) {
  if (template.split(PLACEHOLDER).length !== 2) throw new Error(`_headers must contain ${PLACEHOLDER} exactly once`);
  const out = template.replace(PLACEHOLDER, [...new Set(hashes)].sort().join(" "));
  for (const line of out.split("\n")) {
    if (line.length > MAX_LINE) throw new Error(`_headers line is ${line.length} characters, Cloudflare allows ${MAX_LINE}`);
  }
  return out;
}

// Independent check: every inline script hash appears in the script-src of the policy.
export function missingHashes(headers, hashes) {
  const csp = headers.match(/^\s*Content-Security-Policy:(.*)$/m);
  if (!csp) return ["(no Content-Security-Policy line)"];
  const scriptSrc = csp[1].split(";").map((d) => d.trim().split(/\s+/)).find((d) => d[0] === "script-src") ?? [];
  return [...new Set(hashes)].filter((h) => !scriptSrc.includes(h));
}

function htmlFiles(dir) {
  return readdirSync(dir, { recursive: true })
    .filter((name) => name.endsWith(".html"))
    .map((name) => join(dir, name));
}

function main() {
  const out = fileURLToPath(new URL("../out", import.meta.url));
  const files = htmlFiles(out);
  if (files.length === 0) throw new Error("no HTML files in out/; run next build first");
  const hashes = files.flatMap((f) => inlineScriptHashes(readFileSync(f, "utf8"), f));
  const path = join(out, "_headers");
  writeFileSync(path, fillHeaders(readFileSync(path, "utf8"), hashes));
  const missing = missingHashes(readFileSync(path, "utf8"), hashes);
  if (missing.length) throw new Error(`out/_headers is missing script hashes: ${missing.join(" ")}`);
  console.log(`csp: ${new Set(hashes).size} inline script hashes from ${files.length} HTML files`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`csp: ${error.message}`);
    process.exit(1);
  }
}
