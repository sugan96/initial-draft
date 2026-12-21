// Run: node --test worker/crypto.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { constantTimeEqual, importCookieKey, open, pkceChallenge, seal } from "./crypto.ts";

const keyText = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

test("seal and open round trip, with a fresh IV each time", async () => {
  const key = await importCookieKey(keyText());
  const a = await seal(key, "c", "refresh-token");
  const b = await seal(key, "c", "refresh-token");
  assert.match(a, /^v1\.[A-Za-z0-9_-]+$/);
  assert.notEqual(a, b);
  assert.equal(await open(key, "c", a), "refresh-token");
});

test("a tampered value, another key, another cookie name or no prefix is rejected", async () => {
  const key = await importCookieKey(keyText());
  const other = await importCookieKey(keyText());
  const value = await seal(key, "c", "refresh-token");
  // Change a character inside the IV and one inside the ciphertext. The last character is
  // not used, since some of its bits can be padding.
  for (const i of [5, 25]) {
    const swapped = value[i] === "A" ? "B" : "A";
    assert.equal(await open(key, "c", value.slice(0, i) + swapped + value.slice(i + 1)), null);
  }
  assert.equal(await open(other, "c", value), null);
  assert.equal(await open(key, "d", value), null);
  assert.equal(await open(key, "c", value.slice(3)), null);
  assert.equal(await open(key, "c", "v1."), null);
  assert.equal(await open(key, "c", "v1.!!!"), null);
  assert.equal(await open(key, "c", "v1.A"), null);
});

test("COOKIE_KEY must be base64 of exactly 32 bytes", async () => {
  assert.ok(await importCookieKey(keyText()));
  for (const bad of [undefined, "", "short", btoa("x".repeat(16)), btoa("x".repeat(33)), keyText().replace("=", "")]) {
    assert.equal(await importCookieKey(bad), null, String(bad));
  }
});

test("PKCE challenge matches RFC 7636 appendix B", async () => {
  assert.equal(
    await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

test("constantTimeEqual", () => {
  assert.equal(constantTimeEqual("abc", "abc"), true);
  assert.equal(constantTimeEqual("abc", "abd"), false);
  assert.equal(constantTimeEqual("abc", "ab"), false);
});
