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
- A file the writer adds to the folder by hand in Google Drive is not shown, because the app did not create it. A file the app created and another tool edited is read as normal, with the conflict check. Confirmed in a test against real Google Drive (2026-12-21).
- Moving a project folder to the trash through the API fails with 403 when the folder holds a file the app did not create: "The user has not granted the app ... write access to the child file". Confirmed in the same test. "Delete project" handles this answer by telling the writer to delete the folder in Google Drive (decision 0011-3).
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
- The cookie is `__Host-` prefixed, `HttpOnly`, `Secure` and `SameSite=Strict`. Page scripts cannot read it, and another host under the same domain, such as the staging site, cannot set or replace it.
- Why not a database or KV: nothing to leak at rest, nothing to clean up, nothing that can pass a free limit. The server can use a writer's access only while their browser sends the cookie.
- `POST` endpoints accept only requests from the app's own origin (`Origin` and `Sec-Fetch-Site` are checked) and answer with `Cache-Control: no-store`.
- The `state` and the PKCE verifier for one sign-in are kept in a second short-lived cookie, `SameSite=Lax`, because Google's redirect back is a cross-site navigation.
- If the cookie is missing, cannot be decrypted, or Google refuses the refresh token, the app shows "Reconnect to Google Drive". Autosave pauses, and the edits stay in the draft (decision 0002-3) until the writer signs in again.
- The Content-Security-Policy that decision 0002-5 put off is added with this work. A script injected into the page could ask `/api/auth/token` for an access token; the policy is the guard, and the `drive.file` scope limits the damage to the app's own files.
  - Pages allow only scripts from the app's own origin and the inline scripts whose SHA-256 hashes the build lists. Injected inline scripts, event handler attributes and scripts from other origins are blocked.
  - `connect-src` allows only the app's own origin and `https://www.googleapis.com`. A script that got past the policy still could not send a token to another server with `fetch`.
  - The `/api/auth/*` answers carry `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, set in `worker/auth.ts`, because `_headers` does not apply to answers from the Worker script.
  - The full policy, what forces each relaxation and how the hashes are made: decision 0002-5.

### 5. Cost stays at zero

- Drive API: Standard Tier, no charge. No billing account is linked to the Google Cloud project, so nothing can be billed.
- Worker script: runs for `/api/auth/*`, about one request per writer per hour, and for the rare request for a missing file that is not a page navigation. The Cloudflare free plan allows 100,000 per day for the account, shared by the live and staging Workers. Over the limit the requests fail; they are not billed.
- Static files stay free and unmetered (decision 0009).
- Secrets: `GOOGLE_CLIENT_SECRET` and `COOKIE_KEY` are GitHub repository secrets, and the deploy workflow sets them on the Worker. The staging Worker gets `STAGING_COOKIE_KEY` as its cookie key (decision 0009-4). `GOOGLE_CLIENT_ID` is public and lives in `wrangler.jsonc`.
- The Google client lists three callback URLs: `https://theinitialdraft.com/api/auth/callback`, `https://dev.theinitialdraft.com/api/auth/callback` and `http://localhost:8787/api/auth/callback`.

### 6. Google "Testing" status first

- Only Google accounts added as test users can sign in, up to 100.
- In this status Google expires a refresh token after 7 days, so a test user signs in again every week.
- Publishing to everyone is a later step. It needs a privacy policy page, a terms page and a domain check in Google Search Console, all free. A domain change repeats Google's brand check. The app's domain is `theinitialdraft.com` (decision 0009-1).

### 7. The screens

Design: the `docs/design/home/` and `docs/design/project/` files whose names start with `drive-`, `home-`, `new-project`, `no-local-folders`, `recent-cards` and `sign-in-error`.

- The Google Drive logo is Google's own file (`public/google-drive.png`, from the Drive API branding guide), shown resized and otherwise unchanged. The words "Google Drive" are written in full next to it.
- Connection: the home screen asks the token endpoint once when it loads. A token means connected. A 401 means not connected. Any other failure (network, 502, 503, or a 404 under `next dev`, which has no Worker) also shows as not connected, with no error. The app never stores a token or the connection state in localStorage, sessionStorage, IndexedDB or a cookie.
- "Connect Google Drive" and "Reconnect" are page navigations to `/api/auth/start`. After sign-in the writer lands on the home screen. Nothing the writer was doing is restored, except unsaved edits, which the draft keeps (decision 0002-3). A name typed in the New project dialog is lost.
- A failed sign-in comes back to `/?drive=error`. The home screen shows "Google sign-in did not finish. Try again." and removes the query from the address with a history replace, so a reload does not show it again.
- Browser with local folders: the recent list holds both kinds. Once Drive is connected, or when the list holds a Drive project, each card says where the project lives: "On this computer" or "Google Drive". Under the recent list, a Google Drive area offers "Connect Google Drive", or once connected lists the writer's Drive projects with a loading, an empty and an error state (with Retry) and a "Disconnect" button.
- The first-visit screen (no recent projects, not connected) keeps its layout and gets a third button, "Connect Google Drive", next to "New project" and "Open existing folder". Without it a writer who disconnects, or who has projects only in Google Drive, has no way to connect from this screen. A connected writer with no recent projects sees the projects screen, so their Drive projects show.
- Browser without local folders (Firefox, Safari, phones): Google Drive is the main action. Connected, the screen lists the Drive projects, as cards on a wide screen and as rows on a phone, and "New project" makes a Drive project.
- New project: "Save in" chooses "This computer" (the default where local folders work) or "Google Drive", in "My Drive". Not connected, the Google Drive choice offers "Connect Google Drive". Without local folders there is no choice: the project goes to Google Drive. "Will be created" shows no file extension and no `project.json`.
- Drive project cards in the recent list: not connected, the card says "Click to connect Google Drive" and opens sign-in. A project that is not in the writer's Drive project list (trashed, deleted, or made by another Google account) shows "Not in Google Drive" with Remove. If the list could not be loaded, cards show as ready.
- Connected, the Google Drive area shows "Connected as" and the account email, read with `GET /drive/v3/about?fields=user(emailAddress)`. The `drive.file` scope allows this request: confirmed in a test against real Google Drive (2026-12-21). If the request fails, the area shows without the line.
- No "Changed" date on Drive projects: a folder's `modifiedTime` does not change when a file in it changes. Confirmed in the same test.
- Project screen for a Drive project: a "Google Drive" marker after the project name. The conflict banner says "changed in Google Drive" and offers "Load Google Drive version". Delete says "It moves to your Google Drive trash."
- When a read or a save ends in a sign-out, the project screen shows "Reconnect to Google Drive to keep saving." Autosave pauses, edits keep going to the draft, and the status is "Not saved". This holds for every storage call on the project screen, a character rename and its undo too: a sign-out never shows as an error message.
- "Disconnect" forgets the access token only when the sign-out request succeeds. If it fails, the screen stays connected and shows the error, because the cookie is still there.

### 8. Local development

- `next dev` has no Worker, so sign-in does not work there. The local folder and every screen that does not need Drive work as before.
- Drive is run locally with `pnpm build` and then `pnpm dev:worker`, which runs `wrangler dev` and serves `out/` and the Worker script on one origin, `http://localhost:8787`. That origin's callback URL is registered in the Google client.
- `pnpm dev:worker` passes `--infer-origin-from-routes=false`. Without it, `wrangler dev` gives the script the custom domain's host as the request URL, so the callback URL sent to Google would be `http://theinitialdraft.com/api/auth/callback`, which is not registered.
- Local secrets are in `.dev.vars`, which git ignores.

### 9. Loading states

The writer tested the app against real Google Drive (2026-12-21): it works, with noticeable waits. Measured with a fake Drive that answers each request after 300 ms, opening a project with 3 scripts and 4 character sheets made 22 requests, 15 of them one after another. A character rename made 38, 34 one after another.

First the waits are made shorter, without a change in what the writer sees at the end:

- Requests that do not depend on each other run at the same time: the two folder listings, and the reads of the scripts and the character sheets. At most 4 requests to Drive are in flight at once, so a project of a few dozen files stays inside Drive's rate limits.
- A request whose answer the app already holds is not sent again. Opening a project reads `project.json` once. A read, or an overwrite without a version, right after a listing of the same folder (within 3 seconds) skips the metadata request, as the listing gave the same fields. A folder the app has just made counts as listed and empty. A write with a version always checks it first, as before (decision 1).
- The project screen shows the scripts list and the opened script as soon as they are read. The character list waits for every script and sheet, so a name in it, "Create sheet" and a rename always act on complete data.
- No persistent cache, no service worker, no background sync.

Then every wait the writer can still notice gets an indicator. Design: `docs/design/home/loading-states.html` and `docs/design/project/loading-states.html`.

- Opening a project and switching scripts: the paper shows a skeleton of a screenplay, with bars where the lines would be: the title page block, a scene heading on the left, action lines, a centred character cue, a parenthetical and narrower dialogue. The bars use the editor's page metrics, so nothing moves when the text arrives. The sidebar shows skeleton rows for scripts and characters. A character sheet shows a skeleton of its header card.
- Home: while the first connection check runs, the screen shows skeletons for what is not known yet, never the "Connect Google Drive" screen of a writer who turns out to be connected. The Google Drive project list uses the same skeleton rows.
- Buttons that start a network action show a small spinner and a busy label on the button and cannot be pressed twice: "Create project" ("Creating…"), "Connect Google Drive" and "Reconnect" ("Connecting…"), "Disconnect" ("Disconnecting…"), "Retry" ("Retrying…"), "Delete" ("Deleting…"), "Create sheet" ("Creating…"). The name field for a new or renamed script shows a spinner and "Creating…" or "Renaming…" under it.
- The save status keeps its wording: "Saving…".
- An indicator shows only when a wait passes 150 ms, so fast local folders do not flicker. Once shown it stays at least 400 ms, so it does not flash. Local folder projects use the same components.
- Bars pulse softly. With "reduce motion" set, bars and spinners do not move. A loading region has `aria-busy` and a visually hidden text such as "Loading Heist".
- The bars and the spinner are the app's own small components (`components/loading.tsx`), in the existing colours. No shadcn component is added: its `Skeleton` is a plain pulsing block and its `Spinner` is the same lucide icon used here.
