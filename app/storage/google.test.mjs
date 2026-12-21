// Run: node --test app/storage/google.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { HttpError, isConnected, SignedOutError, tokenSource } from "./google.ts";

// A stand-in for the token endpoint. `answers` are given in order; the last one repeats.
function endpoint(...answers) {
  const calls = [];
  let n = 0;
  const fetch = async (url, init) => {
    calls.push(`${init.method} ${url}`);
    const [status, body] = answers[Math.min(n++, answers.length - 1)];
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  };
  return { fetch, calls };
}

const ok = (token, seconds = 3600) => [200, { access_token: token, expires_in: seconds }];

test("reuses the token until 60 seconds before it runs out", async () => {
  let now = 0;
  const e = endpoint(ok("t1"), ok("t2"));
  const { token } = tokenSource(e.fetch, () => now);
  assert.equal(await token(), "t1");
  now = 3539_000;
  assert.equal(await token(), "t1");
  now = 3540_000;
  assert.equal(await token(), "t2");
  assert.deepEqual(e.calls, ["POST /api/auth/token", "POST /api/auth/token"]);
});

test("callers that ask at the same time share one request", async () => {
  const e = endpoint(ok("t1"));
  const { token } = tokenSource(e.fetch, () => 0);
  assert.deepEqual(await Promise.all([token(), token(), token()]), ["t1", "t1", "t1"]);
  assert.equal(e.calls.length, 1);
});

test("a refused token is replaced once, not again by a second caller", async () => {
  const e = endpoint(ok("t1"), ok("t2"), ok("t3"));
  const { token } = tokenSource(e.fetch, () => 0);
  await token();
  assert.equal(await token("t1"), "t2");
  assert.equal(await token("t1"), "t2"); // t1 was already replaced
  assert.equal(e.calls.length, 2);
});

test("401 is SignedOutError, other failures are HttpError with the status", async () => {
  await assert.rejects(tokenSource(endpoint([401, { error: "signed_out" }]).fetch).token(), SignedOutError);
  await assert.rejects(tokenSource(endpoint([503]).fetch).token(), (e) => e instanceof HttpError && e.status === 503);
});

test("a failed request is not kept; the next call asks again", async () => {
  const e = endpoint([502], ok("t1"));
  const { token } = tokenSource(e.fetch, () => 0);
  await assert.rejects(token(), HttpError);
  assert.equal(await token(), "t1");
});

test("sign-out forgets the token", async () => {
  const e = endpoint(ok("t1"), [204], ok("t2"));
  const s = tokenSource(e.fetch, () => 0);
  await s.token();
  await s.signOut();
  assert.equal(await s.token(), "t2");
  assert.deepEqual(e.calls, ["POST /api/auth/token", "POST /api/auth/signout", "POST /api/auth/token"]);
});

test("a failed sign-out keeps the token, so the writer stays connected", async () => {
  const e = endpoint(ok("t1"), [503], ok("t2"));
  const s = tokenSource(e.fetch, () => 0);
  await s.token();
  await assert.rejects(s.signOut(), (err) => err instanceof HttpError && err.status === 503 && err.message === "Could not disconnect Google Drive. Try again.");
  assert.equal(await s.token(), "t1");
  const offline = tokenSource(async (url) => {
    if (url === "/api/auth/signout") throw new TypeError("offline");
    return new Response(JSON.stringify({ access_token: "t1", expires_in: 3600 }));
  }, () => 0);
  await offline.token();
  await assert.rejects(offline.signOut(), HttpError);
  assert.equal(await offline.token(), "t1");
  assert.deepEqual(e.calls, ["POST /api/auth/token", "POST /api/auth/signout"]);
});

test("connected only when a token comes back; a 401, a 404 or a network failure is not connected", async () => {
  assert.equal(await isConnected(tokenSource(endpoint(ok("t1")).fetch).token), true);
  assert.equal(await isConnected(tokenSource(endpoint([401]).fetch).token), false);
  assert.equal(await isConnected(tokenSource(endpoint([404]).fetch).token), false);
  assert.equal(await isConnected(tokenSource(async () => { throw new TypeError("offline"); }).token), false);
});
