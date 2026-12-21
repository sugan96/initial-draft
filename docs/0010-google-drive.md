# 0010: Google Drive storage

- Status: accepted
- Date: 2026-12-21

## Context

The local folder (decision 0002-1) needs `showDirectoryPicker`, so Firefox, Safari, every browser on iPhone and iPad, and Chrome on Android cannot open a project (decision 0002-2). Google Drive through its API reaches those browsers.

Two limits shape the design:

- It must cost nothing: no paid Google review, no paid Cloudflare plan, no billing account.
- Scripts stay in storage the writer owns. The app's server never sees a script.

## Decisions

### 1. A storage interface with two implementations

The project screen and the home screen stop calling `FileSystemDirectoryHandle` and `FileSystemFileHandle` methods. They call one interface, in `app/storage/`:

- A project has a `kind` (`local` or `drive`), a `key` that stays the same between visits, and a `name`.
- Files are named by path inside the project: `project.json`, `scripts/Heist.fountain`, `characters/maya-rao.md` (decision 0003).
- Operations: list a folder, read, write with a conflict check, create (fails if the path exists), remove, rename.
- A read or a write returns a `version`, a string only the storage understands. A write takes the version the caller last saw and throws `ConflictError` if the file has another one. Local folders use `lastModified`. Drive uses `md5Checksum`.
- Why `md5Checksum` on Drive: it changes only when the content changes. Drive's `version` field also changes when the file is renamed or shared, and that would show a conflict that is not one.
- Drafts and the recent list (decision 0002-4) are keyed by project key and path, not by a file handle. A Drive project has no handle to store.
- The local implementation is built first, with no change in behaviour. Drive is added after it.

### 2. Scope `drive.file`: the app sees only the files it created

- Why: `drive.file` is a non-sensitive scope. Google asks for no review and no security assessment. Every scope that reads the rest of a Drive is restricted, and its yearly assessment is done by a paid third party.
- A project is a folder the app creates in the writer's Drive, with the layout of decision 0003. The app marks the folder with an `appProperties` entry and finds its projects by that mark.
- The home screen lists the writer's Drive projects on any device they sign in on. No Google file picker, so no API key.
- A file the writer adds to the folder by hand in Google Drive is not shown, because the app did not create it. A file the app created and another tool edited is read as normal, with the conflict check.
- The mark is `appProperties: { initialDraft: "project" }`. A Drive project's key is `drive:<folder id>`, and the recent list keeps the folder id.
- Drive allows two files with the same name in a folder, and its names are case-sensitive. The app checks the name, without case, before it creates or renames, like a local folder on macOS and Windows. If two files share a name anyway (made outside the app), an exact match wins over a match without case, and among equals the oldest file wins.
- Every file is uploaded with its content, an empty file too, so it has an `md5Checksum`. If Drive gives no checksum, the file's modified time is the version. A rename also changes the modified time, so this can show a conflict that is not one, but it never hides one.
- A rename is one update of the file's name in Drive. The content and its version stay the same.
- Folder ids are kept while the project is open. A subfolder trashed by hand in Google Drive during that time is not noticed until the project is opened again.
- Deleting a script moves the file to the Drive trash, where the writer can get it back for 30 days. A local folder deletes it for good, as before.
- Out of scope: moving a local project to Drive or back, and projects shared between Google accounts.

### 3. A backend for tokens only

Decision 0002 had no backend. This decision adds one, as small as it can be.

- Why: without a server Google gives a token that lasts about an hour, and a new one needs a click from the writer every time. The writer chose no hourly click over no backend (2026-12-21).
- The Worker that serves the static files (decision 0009) gets a script. It answers only `/api/auth/*`. Every other URL is served from the static files and does not run the script, except a request for a missing file that is not a page navigation: Cloudflare runs the script for it, and the script hands it back to the static files for the 404 page (decision 0009-1).
- `GET /api/auth/start` sends the browser to Google: authorization code flow with PKCE, `access_type=offline`, scope `drive.file`. It is a full page redirect, not a popup, so it works on iPhone and needs no Google script on the page.
- `GET /api/auth/callback` checks `state`, swaps the code for tokens with the client secret, puts the refresh token in a cookie, and sends the browser back to the app.
- `POST /api/auth/token` reads the cookie, asks Google for a new access token and returns it. The page keeps the access token in memory only, and asks again shortly before it runs out.
- `POST /api/auth/signout` revokes the refresh token at Google and clears the cookie.
- The browser calls the Drive API directly with the access token. File names and file contents never pass through the Worker.

### 4. The refresh token lives in an encrypted cookie, and the server stores nothing

- The cookie value is the refresh token encrypted with AES-256-GCM. The key is a Worker secret.
- The cookie is `__Host-` prefixed, `HttpOnly`, `Secure` and `SameSite=Strict`. Page scripts cannot read it, and another site under `sugan.xyz` cannot set or replace it.
- Why not a database or KV: nothing to leak at rest, nothing to clean up, nothing that can pass a free limit. The server can use a writer's access only while their browser sends the cookie.
- `POST` endpoints accept only requests from the app's own origin (`Origin` and `Sec-Fetch-Site` are checked) and answer with `Cache-Control: no-store`.
- The `state` and the PKCE verifier for one sign-in are kept in a second short-lived cookie, `SameSite=Lax`, because Google's redirect back is a cross-site navigation.
- If the cookie is missing, cannot be decrypted, or Google refuses the refresh token, the app shows "Reconnect to Google Drive". Autosave pauses, and the edits stay in the draft (decision 0002-3) until the writer signs in again.
- The Content-Security-Policy that decision 0002-5 put off is added with this work. A script injected into the page could ask `/api/auth/token` for an access token; the policy is the guard, and the `drive.file` scope limits the damage to the app's own files.

### 5. Cost stays at zero

- Drive API: Standard Tier, no charge. No billing account is linked to the Google Cloud project, so nothing can be billed.
- Worker script: runs for `/api/auth/*`, about one request per writer per hour, and for the rare request for a missing file that is not a page navigation. The Cloudflare free plan allows 100,000 per day. Over the limit the requests fail; they are not billed.
- Static files stay free and unmetered (decision 0009).
- Secrets: `GOOGLE_CLIENT_SECRET` and `COOKIE_KEY` are GitHub repository secrets, and the deploy workflow sets them on the Worker. `GOOGLE_CLIENT_ID` is public and lives in `wrangler.jsonc`.

### 6. Google "Testing" status first

- Only Google accounts added as test users can sign in, up to 100.
- In this status Google expires a refresh token after 7 days, so a test user signs in again every week.
- Publishing to everyone is a later step. It needs a privacy policy page, a terms page and a domain check in Google Search Console, all free. A domain change repeats Google's brand check (decision 0009-1 says the domain is temporary).

### 7. The screens

Design: the `docs/design/home/` and `docs/design/project/` files whose names start with `drive-`, `home-`, `new-project`, `no-local-folders`, `recent-cards` and `sign-in-error`.

- The Google Drive logo is Google's own file (`public/google-drive.png`, from the Drive API branding guide), shown resized and otherwise unchanged. The words "Google Drive" are written in full next to it.
- Connection: the home screen asks the token endpoint once when it loads. A token means connected. A 401 means not connected. Any other failure (network, 502, 503, or a 404 under `next dev`, which has no Worker) also shows as not connected, with no error. The app never stores a token or the connection state in localStorage, sessionStorage, IndexedDB or a cookie.
- "Connect Google Drive" and "Reconnect" are page navigations to `/api/auth/start`. After sign-in the writer lands on the home screen. Nothing the writer was doing is restored, except unsaved edits, which the draft keeps (decision 0002-3). A name typed in the New project dialog is lost.
- A failed sign-in comes back to `/?drive=error`. The home screen shows "Google sign-in did not finish. Try again." and removes the query from the address with a history replace, so a reload does not show it again.
- Browser with local folders: the recent list holds both kinds. Once Drive is connected, or when the list holds a Drive project, each card says where the project lives: "On this computer" or "Google Drive". Under the recent list, a Google Drive area offers "Connect Google Drive", or once connected lists the writer's Drive projects with a loading, an empty and an error state (with Retry) and a "Disconnect" button.
- The first-visit screen (no recent projects, not connected) keeps its layout. A connected writer with no recent projects sees the projects screen, so their Drive projects show.
- Browser without local folders (Firefox, Safari, phones): Google Drive is the main action. Connected, the screen lists the Drive projects, as cards on a wide screen and as rows on a phone, and "New project" makes a Drive project.
- New project: "Save in" chooses "This computer" (the default where local folders work) or "Google Drive", in "My Drive". Not connected, the Google Drive choice offers "Connect Google Drive". Without local folders there is no choice: the project goes to Google Drive. "Will be created" shows no file extension and no `project.json`.
- Drive project cards in the recent list: not connected, the card says "Click to connect Google Drive" and opens sign-in. A project that is not in the writer's Drive project list (trashed, deleted, or made by another Google account) shows "Not in Google Drive" with Remove. If the list could not be loaded, cards show as ready.
- No "Connected as" line: the `drive.file` scope may not give the account email. No "Changed" date on Drive projects: Drive does not reliably change a folder's date when a file in it changes.
- Project screen for a Drive project: a "Google Drive" marker after the project name. The conflict banner says "changed in Google Drive" and offers "Load Google Drive version". Delete says "It moves to your Google Drive trash."
- When a read or a save ends in a sign-out, the project screen shows "Reconnect to Google Drive to keep saving." Autosave pauses, edits keep going to the draft, and the status is "Not saved".

### 8. Local development

- `next dev` has no Worker, so sign-in does not work there. The local folder and every screen that does not need Drive work as before.
- Drive is run locally with `pnpm build` and then `pnpm dev:worker`, which runs `wrangler dev` and serves `out/` and the Worker script on one origin, `http://localhost:8787`. That origin's callback URL is registered in the Google client.
- `pnpm dev:worker` passes `--infer-origin-from-routes=false`. Without it, `wrangler dev` gives the script the custom domain's host as the request URL, so the callback URL sent to Google would be `http://initial-draft.sugan.xyz/api/auth/callback`, which is not registered.
- Local secrets are in `.dev.vars`, which git ignores.
