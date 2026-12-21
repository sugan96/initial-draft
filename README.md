# Initial Draft

A screenplay editor for movie scripts that runs in the browser.

https://theinitialdraft.com

## What it does

- Scripts are plain [Fountain](https://fountain.io) text files. They open in other screenwriting apps without conversion.
- The editor shows the script in screenplay page layout, with live page breaks, `(MORE)` and `(CONT'D)`, on A4 or US Letter paper.
- Formatting help: Tab starts a character line, Enter moves to dialogue and back to action, and the editor suggests character names, scene heading prefixes, transitions, locations and times of day.
- Character sheets, one per character. Renaming a character changes the name in every script of the project, and can be undone in one step.
- A title page, filled in on the page and printed as the first page of the PDF.
- PDF export, made in the browser, with the same page breaks as the editor.
- A project is a folder on your computer or in your Google Drive, with one or more scripts that share one cast.
- Autosave with a conflict check: if a file changed somewhere else since the app last read it, the app does not overwrite it and asks what to do.
- Nothing is stored on the app's servers. The only server code handles Google sign-in tokens.

## Where your work lives

- **A folder on your computer.** Works in Chrome, Edge, Opera, Vivaldi and Arc on desktop. The app reads and writes the files in the folder you pick.
- **Google Drive.** Works in any browser, phones included. The app uses the `drive.file` permission, so it can see only the files and folders it created. Files you add to a project folder by hand in Google Drive are not shown.
- Google sign-in is in Google's "Testing" status: only Google accounts added as test users can sign in, and they sign in again every 7 days.
- The browser keeps the recent project list and drafts of unsaved edits for the site you use. They do not move between sites or browsers.

## Development

Requirements: Node.js (the deploy workflow uses Node 26) and pnpm 12.1.0 (set in `package.json`).

```sh
pnpm install
pnpm dev      # development server, http://localhost:3000
pnpm test     # unit tests
pnpm lint     # ESLint
pnpm build    # static export to out/, then adds the script hashes to out/_headers
```

This project uses Next.js 16, which differs from older versions. Read the note in [`AGENTS.md`](AGENTS.md) and the guides in `node_modules/next/dist/docs/` before changing code.

Google Drive does not work under `pnpm dev`, because sign-in needs the Worker script. To run it locally:

1. Copy `.dev.vars.example` to `.dev.vars` and fill in the Google client secret and a cookie key. Git ignores `.dev.vars`.
2. `pnpm build`
3. `pnpm dev:worker`
4. Open http://localhost:8787

## Deployment

The app is a static export served by a Cloudflare Worker with static assets. GitHub Actions (`.github/workflows/deploy.yml`) runs lint, tests and build on every pull request, and deploys on a push:

- `master` deploys the live site, https://theinitialdraft.com
- `dev` deploys the staging site, https://dev.theinitialdraft.com

Repository secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `GOOGLE_CLIENT_SECRET`, `COOKIE_KEY`, `STAGING_COOKIE_KEY`.

Details: [`docs/0009-deployment.md`](docs/0009-deployment.md).

## Documentation

Design and technology decisions are in `docs/`, one file per decision, numbered in order. A decision is written down before the feature is built.

| File | Decision |
|---|---|
| [`0001-screenplay-editor.md`](docs/0001-screenplay-editor.md) | The editor: Fountain format, page breaks, entry shortcuts, suggestions, CodeMirror 6 |
| [`0002-storage-byos.md`](docs/0002-storage-byos.md) | Bring your own storage: local folders, autosave with a conflict check, Content-Security-Policy |
| [`0003-project-format.md`](docs/0003-project-format.md) | The project folder: `project.json`, `scripts/`, `characters/` |
| [`0004-character-sheet.md`](docs/0004-character-sheet.md) | Character sheets, name suggestions and character rename |
| [`0005-ui-components.md`](docs/0005-ui-components.md) | UI components (shadcn/ui), the look, the app icon |
| [`0006-script-management.md`](docs/0006-script-management.md) | Create, rename and delete scripts |
| [`0007-pdf-export.md`](docs/0007-pdf-export.md) | PDF export in the browser |
| [`0008-title-page.md`](docs/0008-title-page.md) | The title page |
| [`0009-deployment.md`](docs/0009-deployment.md) | Cloudflare Worker, GitHub Actions, the live and staging sites |
| [`0010-google-drive.md`](docs/0010-google-drive.md) | Google Drive storage and the sign-in backend |
| [`0011-delete-project.md`](docs/0011-delete-project.md) | Delete a project |

Design mocks of the screens are standalone HTML files in [`docs/design/`](docs/design/).
