# 0002: Storage: bring your own storage

- Status: accepted
- Date: 2026-11-22

## Context

The app runs in the browser. Writers keep their work in storage they own and control. The app never holds a copy of a script or character file. The only server code handles Google sign-in tokens (decision 0010-3); it was added on 2026-12-21, and before that there was no backend.

## Decisions

### 1. Local folder through the File System Access API

The writer picks a project folder with `showDirectoryPicker()`. The app reads and writes files in it directly.

- Why: one code path covers every cloud. If the folder is inside Dropbox, iCloud Drive, Google Drive or OneDrive on the writer's computer, the provider's desktop client syncs it. No OAuth, no API keys, no per-provider code.
- Google Drive through its API is the second storage. It reaches the browsers that have no local folders (decision 2). See decision 0010.

### 2. Local folders in desktop Chromium only

Local folders work in Chrome, Edge, Opera, Vivaldi and Arc on desktop. Other browsers use Google Drive (decision 0010-7), and their home screen says "Folders on your computer work in Chrome, Edge, Opera, Vivaldi and Arc on desktop."

No local folders in:

- Firefox: Mozilla will not implement `showDirectoryPicker`.
- Safari on Mac, and every browser on iPhone and iPad (they all use WebKit).
- Chrome on Android: no directory picker.
- Brave: turns the API off by default (`brave://flags` turns it on).

Detection is a feature check (`"showDirectoryPicker" in window`), not a browser name check.

- Why: a fallback based on the Origin Private File System (OPFS) plus zip import and export was considered and rejected. OPFS data lives inside the browser, can be evicted or cleared with site data, and is weaker than real BYOS. Google Drive is the route to other browsers (decision 0010). OPFS gives the same directory handle type, so it can still be added later without changing the save code.

### 3. Autosave with a conflict check

- When: 1 second after typing stops, when the tab is hidden or closed, and on Cmd+S. Each file saves on its own, so editing one character only writes that character's file.
- Before every write: compare the file's `lastModified` with the value from the last read or write. If it differs, do not write. Stop autosave for that file and show a banner with three choices: **Load disk version**, **Keep mine (overwrite)**, **Save mine as a copy**.
- On window focus: check open files. A file changed on disk with no unsaved edits in the app reloads silently. A file changed on disk with unsaved edits shows the same banner.
- Writes use `createWritable()`, which writes to a temporary file and replaces the real file on `close()`. A crash during a write leaves the old file intact.
- Why: the File System Access API has no reliable cross-browser change event, so the app checks `lastModified` itself. A conflict happens only when two places edit the same file, so the banner is rare. Line-by-line merge is not built; "Save mine as a copy" means nothing is lost.

### 4. IndexedDB holds convenience state only

IndexedDB lives in the writer's browser profile on their own computer. It is per origin, is not synced by the browser, and is cleared when the writer clears site data. It holds:

- Recent projects: folder handles, project names and last-opened dates. Clicking one asks for permission again if the browser needs it. The browser's permission dialog is not reliable: Arc does not show it, and Chrome skips it when file editing is blocked for the site or the dialog was dismissed several times. So when the browser refuses, or has not answered after 2 seconds, the app says so and offers **Pick folder**. The folder picker gives access in every supported browser. An answer that arrives after the writer picked a folder is ignored. A folder that was moved or deleted shows "Not found" with a Remove button.
- Drafts of unsaved edits, for crash protection. A draft is deleted once the file save succeeds.

It is never the source of truth. If it is wiped, the writer loses the recent list and at most the last second of edits. The project folder is unaffected.

- Note: a different origin means different storage. `localhost` during development and the production domain do not share it, and moving the app to a new domain leaves recent lists and drafts behind.

### 5. Static build on Cloudflare Workers static assets

The app is built with Next.js `output: 'export'` and served by a Cloudflare Worker as static assets. Decision 0009 covers the deployment. The Worker's script answers only `/api/auth/*` (decision 0010-3).

- This was Cloudflare Pages at first. It changed before the first deployment: Cloudflare's docs send new projects to Workers, and Pages gets no new features.

- Why: the build fails on server features (Server Actions, cookies, request-based route handlers, dynamic routes without `generateStaticParams`), so a backend cannot be added by accident.
- One page, no dynamic routes. The open project is client state; a folder handle has no meaningful URL.
- Security headers (including the Content-Security-Policy) go in the `_headers` file, which Workers static assets read, because Next's `headers()` config does not work with static export.
- `cacheComponents` and `partialPrefetching` are not used. `cacheComponents` turns on partial prerendering, and the build fails with "PPR cannot be enabled in export mode". Both only help server rendering.
- Content-Security-Policy, added with Google Drive OAuth (decision 0010-4). Every page and static file is served with:

  ```
  default-src 'self'; script-src 'self' <hashes>; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self';
  connect-src 'self' https://www.googleapis.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
  ```

  - `script-src` has no `'unsafe-inline'` and no `'unsafe-eval'`. Next's static export puts inline scripts in each HTML file (the React Server Components payload and the Turbopack chunk list). A nonce is not possible: Next's CSP guide says "Static pages are generated at build time, when no request or response headers exist", so no nonce can be added. So the policy lists the SHA-256 hash of each inline script.
  - How the hashes are made: `pnpm build` runs `next build`, then `scripts/csp-headers.mjs`. The script reads every HTML file in `out/`, hashes the text of each inline `<script>` as the browser will (UTF-8, CR and CRLF turned into LF), and writes one policy per page into `out/_headers`. The policy is written once, in `public/_headers`, with `SCRIPT_HASHES` where the hashes go. The script copies that line for each page, so no directive is repeated by hand.
  - The build fails if a page has a script it cannot parse, a script with both `src` and inline text, an inline event handler attribute (`onclick=` and similar), a `javascript:` URL, or if `SCRIPT_HASHES` is not in `_headers` exactly once. After writing, it reads `out/_headers` back, applies the rules the way Cloudflare does, and fails if a page or an unknown path would get no policy or more than one, if a page's policy lacks one of its hashes, if two rules have the same path, if a line is over 2,000 characters, or if there are more than 100 rules. CI runs `pnpm build` on every pull request, so a broken policy cannot be merged. `pnpm test` covers the script itself.
  - One policy per page, so the length of a line does not grow with the number of pages. The first version had one policy with the hashes of all pages, and 5 HTML files took 1,662 of the 2,000 characters.
    - `/*` sets the policy for every path without a rule of its own: the static files, the home page and the 404 answer for any unknown URL. It has the hashes of `index.html` and `404.html`.
    - Every other page has a rule with its exact path, for example `/privacy`. It first removes the policy of `/*` (`! Content-Security-Policy`), then sets its own.
    - Why the home page has no rule: Cloudflare's docs (https://developers.cloudflare.com/workers/static-assets/headers/) say "Matching rules run in alphabetical (UTF-8 byte) order of their path or URL pattern, not in the order they appear in `_headers`" and "`!` only removes default headers or headers from patterns that sort earlier". `/` sorts before `/*`, so a `/` rule cannot remove the policy of `/*`, and the home page would get two.
    - Limits: "You may define up to 100 header rules. Each line in the `_headers` file has a 2,000 character limit." `/*` and the staging rule use two, so 98 pages besides the home page and the 404 page fit.
  - `style-src 'unsafe-inline'` is forced by CodeMirror. Its style library (`style-mod`) adds a `<style>` element with generated rules to the document at run time; it uses a constructed style sheet only inside a shadow root. With `style-src 'self'` the browser blocks it ("Applying inline style violates ... style-src 'self'") and the editor loses its layout. Next's default 404 page also has an inline `<style>` and `style=` attributes. React `style={...}` props do not need it, because React sets them through the DOM style object. A style hash cannot be used next to `'unsafe-inline'`: the browser then ignores `'unsafe-inline'`.
  - `img-src 'self'`: the Google Drive logo is `/google-drive.png`. `font-src 'self'`: `next/font` downloads the Google font at build time and serves it from `/_next/static/media/`. `connect-src`: the app's own `/api/auth/*`, the `/fonts/*.ttf` files for PDF export, and the Drive API (`/drive/v3` and `/upload/drive/v3` are both on `www.googleapis.com`). Sign-in goes to `accounts.google.com` as a page navigation, which `connect-src` does not cover.
  - No `worker-src` or `blob:`: nothing starts a worker. PDF export saves through a `blob:` link download, which is a navigation, not a fetch.
  - `next dev` does not read `_headers`, so the policy is enforced only under `wrangler dev` and in production. Development needs `'unsafe-eval'` (Next's CSP guide: "In development, `'unsafe-eval'` is required because React uses `eval`"), so the development server must not get this policy.
  - Risk: a Next upgrade can change the inline scripts. The hashes are made from the real build output on every build, so this needs no manual change, but test the pages under `wrangler dev` after an upgrade.
- Other headers on every page and static file: `Strict-Transport-Security: max-age=31536000` (without `includeSubDomains` and without `preload`: the app is on a subdomain of a domain that is used for other things); `Permissions-Policy` that turns off features the app does not use (camera, microphone, geolocation, payment, USB, serial, HID, MIDI, motion sensors, screen capture); `Cross-Origin-Opener-Policy: same-origin` (sign-in is a full-page redirect and the app opens no popups); `X-Content-Type-Options: nosniff`; `X-Frame-Options: DENY`; `Referrer-Policy: no-referrer`. Browsers ignore `Strict-Transport-Security` on `http://localhost`.
- `_headers` applies to static assets, including the `404.html` answer for a missing URL. Cloudflare's docs: "Custom headers defined in the `_headers` file are not applied to responses generated by your Worker code". The `/api/auth/*` answers therefore set their own headers in `worker/auth.ts`, including `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`.
- Keep one `Content-Security-Policy` line in `public/_headers`. Cloudflare joins a header that two matching rules set with a comma, and a comma in this header means a second policy. The browser enforces both, and the scripts of the page are blocked.
