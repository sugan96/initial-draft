# 0009: Deployment

- Status: accepted
- Date: 2026-12-06

## Context

The app is a static export (decision 0002-5). It needs a public URL, and a deployment that does not depend on anyone's laptop.

## Decisions

### 1. Served by a Cloudflare Worker with static assets only

`wrangler.jsonc` names the Worker `initial-draft` and points its assets at `out/`, the folder `next build` writes. The Worker has a small script, `worker/index.ts`, for the Google sign-in endpoints under `/api/auth/*` only (decision 0010-3).

- `run_worker_first: ["/api/*"]` runs the script for `/api/*` before the assets. Every other request is served from the assets first.
- A request that matches no file and is not a page navigation (for example a missing `.js` file) also reaches the script, because Cloudflare calls the script when no asset matches. The script hands it back to the assets, which answer with `404.html` and status 404. A page navigation to a missing URL gets `404.html` without the script.

- Why Workers and not Pages: see decision 0002-5.
- A URL that matches no file gets `404.html` with status 404 (`not_found_handling: "404-page"`).
- `public/_headers` is copied to `out/` by the build, and Cloudflare applies it to static assets, not to answers from the Worker script. `pnpm build` runs `next build` and then `scripts/csp-headers.mjs`, which writes the inline script hashes into `out/_headers` (decision 0002-5). Deploy only an `out/` made by `pnpm build`: after `next build` alone, `out/_headers` still has the `SCRIPT_HASHES` placeholder, and the pages' inline scripts are blocked.
- `wrangler` is a dev dependency, so the lockfile pins the version that deploys.
- The app is served at `initial-draft.sugan.xyz`, a custom domain set in `wrangler.jsonc`. Cloudflare creates the DNS record and the certificate on deploy. The `sugan.xyz` zone is in the same Cloudflare account.
- The `workers.dev` URL and preview URLs are off, so the app has one origin. Storage is per origin (decision 0002-4 note), and a second URL would have its own recent list and drafts.
- This domain is temporary. A move to another domain changes the origin, and the recent list and drafts do not follow. Project folders are not affected.

### 2. GitHub Actions deploys on a push to `master`

One workflow, `.github/workflows/deploy.yml`.

- A pull request runs lint, tests and build. Nothing is deployed.
- A push to `master` runs lint, tests and build, then `wrangler deploy`.
- `dev` stays the branch that work merges into. Merging `dev` into `master` is the release.
- Why not Cloudflare's own Git build: lint and build already run in GitHub for pull requests, and one place for both is easier to follow.
- No preview deployment per pull request. Each preview would be a new origin with an empty recent list, and pull requests from forks cannot read the secrets.
- Two deployments of `master` never run at the same time. A newer push waits for the running one.

### 3. Credentials are GitHub repository secrets

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token made from the "Edit Cloudflare Workers" template, limited to the one account, with only: Workers Scripts edit, Account Settings read, Workers Routes edit on the zone, User Details read, Memberships read.
- `CLOUDFLARE_ACCOUNT_ID`: the account the Worker belongs to.
- `GOOGLE_CLIENT_SECRET` and `COOKIE_KEY`: the Worker secrets for Google sign-in (decision 0010-5). The deploy step passes them to `wrangler deploy --secrets-file`, which uploads them with the new version and keeps secrets it is not given. When a repository secret is empty or missing, it is left out of the file, the Worker keeps its earlier value, and with no value at all the sign-in endpoints answer 503.
- Only the deploy step gets them, and it runs only on `master`. Lint, tests, build and pull requests never see them.
