// Google sign-in endpoints under /api/auth/* (docs/0010-google-drive.md decisions 3 and 4).
// The refresh token lives only in an encrypted cookie; nothing is stored on the server.
// Never log tokens, codes, cookies or secrets.

import { constantTimeEqual, importCookieKey, open, pkceChallenge, randomToken, seal } from "./crypto.ts";

export interface Env {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  COOKIE_KEY?: string;
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const SCOPE = "https://www.googleapis.com/auth/drive.file";

export const STATE_COOKIE = "__Host-drive-state";
export const REFRESH_COOKIE = "__Host-drive-refresh";
const STATE_SECONDS = 600;
const REFRESH_SECONDS = 400 * 24 * 60 * 60;

// public/_headers does not reach responses from this script, so they carry their own policy.
const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function respond(status: number, body: unknown, cookies: string[] = [], location?: string): Response {
  const headers = new Headers(SECURITY_HEADERS);
  if (body !== null) headers.set("Content-Type", "application/json");
  if (location) headers.set("Location", location);
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

function setCookie(name: string, value: string, maxAge: number, sameSite: "Lax" | "Strict"): string {
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=${sameSite}`;
}

const clearState = setCookie(STATE_COOKIE, "", 0, "Lax");
const clearRefresh = setCookie(REFRESH_COOKIE, "", 0, "Strict");

function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

// Logs a fixed reason, plus Google's error code when it is a plain code. Never a token.
function logFailure(reason: string, googleError?: unknown): void {
  const code = typeof googleError === "string" && /^[a-z_]{1,64}$/.test(googleError) ? ` (${googleError})` : "";
  console.warn(`auth: ${reason}${code}`);
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await response.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function postForm(fetchFn: Fetch, url: string, fields: Record<string, string>): Promise<Response> {
  return fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
}

// A POST is accepted only from the app's own origin (CSRF guard).
function sameOrigin(request: Request, origin: string): boolean {
  if (request.headers.get("Origin") !== origin) return false;
  const site = request.headers.get("Sec-Fetch-Site");
  return site === null || site === "same-origin";
}

interface Config {
  clientId: string;
  clientSecret: string;
  key: CryptoKey;
}

async function loadConfig(env: Env): Promise<Config | null> {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  if (typeof clientId !== "string" || !clientId.trim()) return null;
  if (typeof clientSecret !== "string" || !clientSecret.trim()) return null;
  const key = await importCookieKey(env.COOKIE_KEY);
  if (!key) return null;
  return { clientId, clientSecret, key };
}

async function start(config: Config, origin: string): Promise<Response> {
  const state = randomToken();
  const verifier = randomToken();
  const expires = Date.now() + STATE_SECONDS * 1000;
  const cookie = await seal(config.key, STATE_COOKIE, JSON.stringify({ state, verifier, expires }));
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: `${origin}/api/auth/callback`,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: "S256",
    state,
  }).toString();
  return respond(302, null, [setCookie(STATE_COOKIE, cookie, STATE_SECONDS, "Lax")], url.toString());
}

async function readState(config: Config, request: Request): Promise<{ state: string; verifier: string } | null> {
  const raw = readCookie(request, STATE_COOKIE);
  if (!raw) return null;
  const plain = await open(config.key, STATE_COOKIE, raw);
  if (!plain) return null;
  try {
    const value: unknown = JSON.parse(plain);
    if (!value || typeof value !== "object") return null;
    const { state, verifier, expires } = value as Record<string, unknown>;
    if (typeof state !== "string" || typeof verifier !== "string" || typeof expires !== "number") return null;
    if (Date.now() > expires) return null;
    return { state, verifier };
  } catch {
    return null;
  }
}

async function callback(config: Config, request: Request, origin: string, fetchFn: Fetch): Promise<Response> {
  const fail = (reason: string, googleError?: unknown) => {
    logFailure(reason, googleError);
    return respond(302, null, [clearState], `${origin}/?drive=error`);
  };
  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  const state = params.get("state");
  if (params.has("error")) return fail("google returned an error", params.get("error"));
  if (!code || !state) return fail("missing code or state");
  const saved = await readState(config, request);
  if (!saved) return fail("missing or invalid state cookie");
  if (!constantTimeEqual(state, saved.state)) return fail("state does not match");

  let response: Response;
  try {
    response = await postForm(fetchFn, TOKEN_URL, {
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: `${origin}/api/auth/callback`,
      grant_type: "authorization_code",
      code_verifier: saved.verifier,
    });
  } catch {
    return fail("token request failed");
  }
  const body = await readJson(response);
  if (!response.ok) return fail("code exchange refused", body.error);
  const refreshToken = body.refresh_token;
  if (typeof refreshToken !== "string" || !refreshToken) return fail("no refresh token");
  const scopes = typeof body.scope === "string" ? body.scope.split(" ") : [];
  if (!scopes.includes(SCOPE)) return fail("drive.file scope not granted");

  const sealed = await seal(config.key, REFRESH_COOKIE, refreshToken);
  return respond(302, null, [setCookie(REFRESH_COOKIE, sealed, REFRESH_SECONDS, "Strict"), clearState], `${origin}/`);
}

async function readRefresh(config: Config, request: Request): Promise<{ present: boolean; token: string | null }> {
  const raw = readCookie(request, REFRESH_COOKIE);
  if (!raw) return { present: false, token: null };
  return { present: true, token: await open(config.key, REFRESH_COOKIE, raw) };
}

async function token(config: Config, request: Request, fetchFn: Fetch): Promise<Response> {
  const { present, token: refreshToken } = await readRefresh(config, request);
  if (!refreshToken) return respond(401, { error: "signed_out" }, present ? [clearRefresh] : []);

  let response: Response;
  try {
    response = await postForm(fetchFn, TOKEN_URL, {
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });
  } catch {
    logFailure("refresh request failed");
    return respond(502, { error: "google_unreachable" });
  }
  const body = await readJson(response);
  if (!response.ok) {
    logFailure("refresh refused", body.error);
    if (body.error === "invalid_grant") return respond(401, { error: "signed_out" }, [clearRefresh]);
    return respond(502, { error: "google_unreachable" });
  }
  const accessToken = body.access_token;
  const expiresIn = body.expires_in;
  if (typeof accessToken !== "string" || !accessToken || typeof expiresIn !== "number") {
    logFailure("refresh answer has no access token");
    return respond(502, { error: "google_unreachable" });
  }
  return respond(200, { access_token: accessToken, expires_in: expiresIn });
}

async function signout(config: Config, request: Request, fetchFn: Fetch): Promise<Response> {
  const { token: refreshToken } = await readRefresh(config, request);
  if (refreshToken) {
    try {
      // Best effort: the cookie is cleared even if Google cannot be reached.
      await postForm(fetchFn, REVOKE_URL, { token: refreshToken });
    } catch {
      logFailure("revoke request failed");
    }
  }
  return respond(204, null, [clearRefresh]);
}

// Handles every /api/* request. Other paths never reach this function.
export async function handleApi(request: Request, env: Env, fetchFn: Fetch): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith("/api/auth/")) return respond(404, { error: "not_found" });

  // Fail closed: no default key, no partial configuration.
  const config = await loadConfig(env);
  if (!config) return respond(503, { error: "not_configured" });

  const routes: Record<string, "GET" | "POST"> = {
    "/api/auth/start": "GET",
    "/api/auth/callback": "GET",
    "/api/auth/token": "POST",
    "/api/auth/signout": "POST",
  };
  const method = routes[path];
  if (!method) return respond(404, { error: "not_found" });
  if (request.method !== method) {
    const response = respond(405, { error: "method_not_allowed" });
    response.headers.set("Allow", method);
    return response;
  }
  if (method === "POST" && !sameOrigin(request, url.origin)) return respond(403, { error: "forbidden" });

  if (path === "/api/auth/start") return start(config, url.origin);
  if (path === "/api/auth/callback") return callback(config, request, url.origin, fetchFn);
  if (path === "/api/auth/token") return token(config, request, fetchFn);
  return signout(config, request, fetchFn);
}
