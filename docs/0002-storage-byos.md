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
- Security headers (including the Content-Security-Policy needed once Google Drive OAuth arrives) go in the `_headers` file, which Workers static assets read, because Next's `headers()` config does not work with static export.
- `cacheComponents` and `partialPrefetching` are not used. `cacheComponents` turns on partial prerendering, and the build fails with "PPR cannot be enabled in export mode". Both only help server rendering.
- No Content-Security-Policy yet. Next's static export uses inline scripts, so a CSP needs script hashes. It is added together with Google Drive OAuth.
