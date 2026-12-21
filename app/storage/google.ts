// The Google access token, from the app's own token endpoint (docs/0010-google-drive.md decision 3).
// The token is kept in memory only: never in localStorage, sessionStorage, IndexedDB or a cookie.

/** The writer is not signed in to Google, or the sign-in ended. The UI shows "Reconnect to Google Drive". */
export class SignedOutError extends Error {
  constructor() {
    super("Reconnect to Google Drive.");
    this.name = "SignedOutError";
  }
}

/** A request failed. `status` is the HTTP status; `reason` is Google's error reason when it gave one. */
export class HttpError extends Error {
  readonly status: number;
  readonly reason: string | undefined;
  constructor(status: number, message: string, reason?: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.reason = reason;
  }
}

/**
 * Gives an access token. Pass the token Google refused to get a new one; a token that was
 * already replaced is not dropped again. Throws SignedOutError or HttpError.
 */
export type Token = (rejected?: string) => Promise<string>;

// A token is used until this long before it runs out.
const MARGIN_MS = 60_000;

export function tokenSource(get: typeof fetch = (u, i) => fetch(u, i), now: () => number = Date.now) {
  let token: string | null = null;
  let until = 0;
  let pending: Promise<string> | null = null;

  async function load(): Promise<string> {
    const res = await get("/api/auth/token", { method: "POST", credentials: "same-origin" });
    if (res.status === 401) throw new SignedOutError();
    if (!res.ok) throw new HttpError(res.status, "Could not connect to Google Drive. Try again in a minute.");
    const body = (await res.json()) as { access_token: string; expires_in: number };
    token = body.access_token;
    until = now() + body.expires_in * 1000 - MARGIN_MS;
    return token;
  }

  const read: Token = (rejected) => {
    if (rejected !== undefined && rejected === token) token = null;
    if (token !== null && now() < until) return Promise.resolve(token);
    // Callers that ask while a request is out share it.
    pending ??= load().finally(() => {
      pending = null;
    });
    return pending;
  };

  /**
   * Ends the sign-in at Google and forgets the token. If the request fails the cookie is still there,
   * so the token is kept and the writer stays connected (docs/0010-google-drive.md decision 7).
   */
  async function signOut(): Promise<void> {
    const failed = "Could not disconnect Google Drive. Try again.";
    const res = await get("/api/auth/signout", { method: "POST", credentials: "same-origin" }).catch(() => {
      throw new HttpError(0, failed);
    });
    if (!res.ok) throw new HttpError(res.status, failed);
    token = null;
    until = 0;
  }

  return { token: read, signOut };
}

/** The app's token source. Sign-in is a page navigation to /api/auth/start. */
export const google = tokenSource();

/**
 * True when a token can be had. Any failure, not only a 401, reads as not connected
 * (docs/0010-google-drive.md decision 7): `next dev` has no Worker and answers 404.
 */
export const isConnected = (t: Token = google.token) => t().then(() => true, () => false);

/** Starts Google sign-in. A full page navigation: the Worker sends the browser to Google and back to the home screen. */
// Not a Next page: the Worker answers it, so Next's router cannot go there.
// eslint-disable-next-line @next/next/no-location-assign-relative-destination
export const signIn = () => window.location.assign("/api/auth/start");
