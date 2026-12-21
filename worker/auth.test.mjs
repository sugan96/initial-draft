// Run: node --test worker/auth.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleApi, REFRESH_COOKIE, STATE_COOKIE } from "./auth.ts";
import { importCookieKey, open, pkceChallenge, seal } from "./crypto.ts";

const ORIGIN = "https://app.example";
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const env = {
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
  COOKIE_KEY: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))),
};
const key = await importCookieKey(env.COOKIE_KEY);

// Fake Google: records requests and answers with the given status and JSON body.
function google(status, body) {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, form: new URLSearchParams(init.body) });
    if (status === "throw") throw new TypeError("network");
    return new Response(JSON.stringify(body), { status });
  };
  return { calls, fetchFn };
}
const noGoogle = async () => assert.fail("Google must not be called");

function request(path, { method = "GET", cookie, origin, site } = {}) {
  const headers = new Headers();
  if (cookie) headers.set("Cookie", cookie);
  if (origin) headers.set("Origin", origin);
  if (site) headers.set("Sec-Fetch-Site", site);
  return new Request(ORIGIN + path, { method, headers });
}
const post = (path, options = {}) => request(path, { method: "POST", origin: ORIGIN, ...options });

const cookies = (response) => response.headers.getSetCookie();
const cookieNamed = (response, name) => cookies(response).find((c) => c.startsWith(name + "="));
const valueOf = (setCookie) => setCookie.split(";")[0].slice(setCookie.indexOf("=") + 1);

function assertApiHeaders(response) {
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.match(response.headers.get("Content-Security-Policy"), /^default-src 'none'; frame-ancestors 'none'/);
}

async function stateCookie(state = "the-state", verifier = "the-verifier", expires = Date.now() + 60_000) {
  return `${STATE_COOKIE}=${await seal(key, STATE_COOKIE, JSON.stringify({ state, verifier, expires }))}`;
}
const refreshCookie = async (token = "refresh-1") => `${REFRESH_COOKIE}=${await seal(key, REFRESH_COOKIE, token)}`;

test("missing or bad configuration answers 503 on every auth path", async () => {
  const bad = [
    {},
    { ...env, GOOGLE_CLIENT_ID: "" },
    { ...env, GOOGLE_CLIENT_SECRET: " " },
    { ...env, COOKIE_KEY: undefined },
    { ...env, COOKIE_KEY: btoa("x".repeat(16)) },
  ];
  for (const config of bad) {
    for (const path of ["/api/auth/start", "/api/auth/callback", "/api/auth/nope"]) {
      const response = await handleApi(request(path), config, noGoogle);
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: "not_configured" });
      assertApiHeaders(response);
    }
    const response = await handleApi(post("/api/auth/token"), config, noGoogle);
    assert.equal(response.status, 503);
  }
});

test("unknown paths answer 404 JSON and wrong methods 405", async () => {
  for (const path of ["/api/auth/nope", "/api/other", "/api/"]) {
    const response = await handleApi(request(path), env, noGoogle);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "not_found" });
    assertApiHeaders(response);
  }
  assert.equal((await handleApi(post("/api/auth/start"), env, noGoogle)).status, 405);
  assert.equal((await handleApi(request("/api/auth/token"), env, noGoogle)).status, 405);
  assert.equal((await handleApi(request("/api/auth/signout"), env, noGoogle)).status, 405);
});

test("start sets the state cookie and redirects to Google with PKCE", async () => {
  const response = await handleApi(request("/api/auth/start"), env, noGoogle);
  assert.equal(response.status, 302);
  assertApiHeaders(response);
  const location = new URL(response.headers.get("Location"));
  assert.equal(location.origin + location.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  const q = location.searchParams;
  assert.equal(q.get("client_id"), "client-id");
  assert.equal(q.get("redirect_uri"), ORIGIN + "/api/auth/callback");
  assert.equal(q.get("response_type"), "code");
  assert.equal(q.get("scope"), SCOPE);
  assert.equal(q.get("access_type"), "offline");
  assert.equal(q.get("prompt"), "consent");
  assert.equal(q.get("code_challenge_method"), "S256");

  const set = cookieNamed(response, STATE_COOKIE);
  assert.match(set, /; Max-Age=600; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
  const saved = JSON.parse(await open(key, STATE_COOKIE, valueOf(set)));
  assert.equal(saved.state, q.get("state"));
  assert.equal(q.get("code_challenge"), await pkceChallenge(saved.verifier));
  assert.ok(saved.state.length >= 43 && saved.verifier.length >= 43);
});

function assertCallbackFailed(response) {
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Location"), ORIGIN + "/?drive=error");
  assert.match(cookieNamed(response, STATE_COOKIE), /^__Host-drive-state=; Max-Age=0;/);
  assert.equal(cookieNamed(response, REFRESH_COOKIE), undefined);
}

test("callback rejects a wrong, missing or expired state without calling Google", async () => {
  const cases = [
    request("/api/auth/callback?code=c&state=other", { cookie: await stateCookie() }),
    request("/api/auth/callback?code=c&state=the-state"),
    request("/api/auth/callback?code=c", { cookie: await stateCookie() }),
    request("/api/auth/callback?code=c&state=the-state", { cookie: `${STATE_COOKIE}=v1.garbage` }),
    request("/api/auth/callback?code=c&state=the-state", {
      cookie: await stateCookie("the-state", "v", Date.now() - 1),
    }),
    // A refresh cookie value cannot pass as a state cookie: the cookie name is authenticated.
    request("/api/auth/callback?code=c&state=the-state", {
      cookie: `${STATE_COOKIE}=${await seal(key, REFRESH_COOKIE, JSON.stringify({ state: "the-state", verifier: "v", expires: Date.now() + 60_000 }))}`,
    }),
    request("/api/auth/callback?error=access_denied&state=the-state", { cookie: await stateCookie() }),
  ];
  for (const req of cases) assertCallbackFailed(await handleApi(req, env, noGoogle));
});

test("callback requires a refresh token and the drive.file scope", async () => {
  const bodies = [
    { access_token: "a", expires_in: 3599, scope: SCOPE },
    { access_token: "a", expires_in: 3599, refresh_token: "r" },
    { access_token: "a", expires_in: 3599, refresh_token: "r", scope: "openid email" },
  ];
  for (const body of bodies) {
    const { fetchFn } = google(200, body);
    const req = request("/api/auth/callback?code=c&state=the-state", { cookie: await stateCookie() });
    assertCallbackFailed(await handleApi(req, env, fetchFn));
  }
  for (const status of [400, 500, "throw"]) {
    const { fetchFn } = google(status, { error: "invalid_grant", error_description: "secret detail" });
    const req = request("/api/auth/callback?code=c&state=the-state", { cookie: await stateCookie() });
    assertCallbackFailed(await handleApi(req, env, fetchFn));
  }
});

test("callback success exchanges the code and sets the refresh cookie", async () => {
  const { calls, fetchFn } = google(200, {
    access_token: "a",
    expires_in: 3599,
    refresh_token: "refresh-1",
    scope: `${SCOPE} openid`,
  });
  const req = request("/api/auth/callback?code=the-code&state=the-state", { cookie: await stateCookie() });
  const response = await handleApi(req, env, fetchFn);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Location"), ORIGIN + "/");
  assertApiHeaders(response);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://oauth2.googleapis.com/token");
  assert.deepEqual(Object.fromEntries(calls[0].form), {
    code: "the-code",
    client_id: "client-id",
    client_secret: "client-secret",
    redirect_uri: ORIGIN + "/api/auth/callback",
    grant_type: "authorization_code",
    code_verifier: "the-verifier",
  });

  const set = cookieNamed(response, REFRESH_COOKIE);
  assert.match(set, /^__Host-drive-refresh=v1\.[A-Za-z0-9_-]+; Max-Age=34560000; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  assert.equal(await open(key, REFRESH_COOKIE, valueOf(set)), "refresh-1");
  assert.ok(!set.includes("refresh-1"));
  assert.match(cookieNamed(response, STATE_COOKIE), /^__Host-drive-state=; Max-Age=0;/);
});

test("token returns a new access token", async () => {
  const { calls, fetchFn } = google(200, { access_token: "access-2", expires_in: 3599, scope: SCOPE });
  const response = await handleApi(post("/api/auth/token", { cookie: await refreshCookie() }), env, fetchFn);
  assert.equal(response.status, 200);
  assertApiHeaders(response);
  assert.deepEqual(await response.json(), { access_token: "access-2", expires_in: 3599 });
  assert.deepEqual(Object.fromEntries(calls[0].form), {
    client_id: "client-id",
    client_secret: "client-secret",
    refresh_token: "refresh-1",
    grant_type: "refresh_token",
  });
  assert.deepEqual(cookies(response), []);
});

test("token without a usable cookie answers 401 signed_out", async () => {
  const none = await handleApi(post("/api/auth/token"), env, noGoogle);
  assert.equal(none.status, 401);
  assert.deepEqual(await none.json(), { error: "signed_out" });
  assert.deepEqual(cookies(none), []);

  const bad = await handleApi(post("/api/auth/token", { cookie: `${REFRESH_COOKIE}=v1.bad` }), env, noGoogle);
  assert.equal(bad.status, 401);
  assert.match(cookieNamed(bad, REFRESH_COOKIE), /^__Host-drive-refresh=; Max-Age=0;/);
});

test("token with invalid_grant answers 401 and clears the cookie", async () => {
  const { fetchFn } = google(400, { error: "invalid_grant" });
  const response = await handleApi(post("/api/auth/token", { cookie: await refreshCookie() }), env, fetchFn);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "signed_out" });
  assert.match(cookieNamed(response, REFRESH_COOKIE), /^__Host-drive-refresh=; Max-Age=0; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
});

test("token answers 502 and keeps the cookie when Google fails otherwise", async () => {
  const cases = [google(500, { error: "internal" }), google(400, { error: "invalid_client" }), google("throw"), google(200, {})];
  for (const { fetchFn } of cases) {
    const response = await handleApi(post("/api/auth/token", { cookie: await refreshCookie() }), env, fetchFn);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "google_unreachable" });
    assert.deepEqual(cookies(response), []);
  }
});

test("POST with a foreign or missing Origin, or a cross-site fetch, answers 403", async () => {
  for (const path of ["/api/auth/token", "/api/auth/signout"]) {
    const cookie = await refreshCookie();
    for (const req of [
      request(path, { method: "POST", cookie }),
      post(path, { cookie, origin: "https://evil.example" }),
      post(path, { cookie, origin: "null" }),
      post(path, { cookie, origin: "http://app.example" }),
      post(path, { cookie, site: "same-site" }),
      post(path, { cookie, site: "cross-site" }),
    ]) {
      const response = await handleApi(req, env, noGoogle);
      assert.equal(response.status, 403);
      assertApiHeaders(response);
      assert.deepEqual(cookies(response), []);
    }
  }
  const { fetchFn } = google(200, { access_token: "a", expires_in: 1 });
  const ok = await handleApi(post("/api/auth/token", { cookie: await refreshCookie(), site: "same-origin" }), env, fetchFn);
  assert.equal(ok.status, 200);
});

test("signout revokes the token and clears the cookie", async () => {
  const { calls, fetchFn } = google(200, {});
  const response = await handleApi(post("/api/auth/signout", { cookie: await refreshCookie() }), env, fetchFn);
  assert.equal(response.status, 204);
  assertApiHeaders(response);
  assert.equal(calls[0].url, "https://oauth2.googleapis.com/revoke");
  assert.equal(calls[0].form.get("token"), "refresh-1");
  assert.match(cookieNamed(response, REFRESH_COOKIE), /^__Host-drive-refresh=; Max-Age=0;/);

  for (const { fetchFn: failing } of [google("throw"), google(500, {})]) {
    const r = await handleApi(post("/api/auth/signout", { cookie: await refreshCookie() }), env, failing);
    assert.equal(r.status, 204);
    assert.match(cookieNamed(r, REFRESH_COOKIE), /^__Host-drive-refresh=; Max-Age=0;/);
  }
  const signedOut = await handleApi(post("/api/auth/signout"), env, noGoogle);
  assert.equal(signedOut.status, 204);
});
