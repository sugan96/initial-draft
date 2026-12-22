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
- `public/_headers` is copied to `out/` by the build, and Cloudflare applies it to static assets, not to answers from the Worker script. `pnpm build` runs `next build` and then `scripts/csp-headers.mjs`, which writes one Content-Security-Policy per page, with the hashes of its inline scripts, into `out/_headers` (decision 0002-5). Deploy only an `out/` made by `pnpm build`: after `next build` alone, `out/_headers` still has the `SCRIPT_HASHES` placeholder, and the pages' inline scripts are blocked.
- `wrangler` is a dev dependency, so the lockfile pins the version that deploys.
- The app is served at `theinitialdraft.com`, a custom domain set in `wrangler.jsonc`. Cloudflare creates the DNS record and the certificate on deploy. The `theinitialdraft.com` zone is in the same Cloudflare account. In CI, `wrangler deploy` does not ask before it replaces an existing DNS record on the hostname or takes the hostname from another Worker.
- The `workers.dev` URL and preview URLs are off, so the live app has one origin. Storage is per origin (decision 0002-4 note), and a second URL would have its own recent list and drafts.
- Until 2026-12-21 the app was at `initial-draft.sugan.xyz`. `wrangler.jsonc` no longer lists that address. After the first deploy to the new domain, check in the Cloudflare dashboard that it is detached from the Worker. The recent list and drafts kept in the browser there did not move; project folders are not affected.
- `www.theinitialdraft.com` redirects to `theinitialdraft.com` with status 301 and keeps the query string. It is set up in the Cloudflare dashboard, not in this repository and not in `wrangler.jsonc`: a proxied placeholder DNS record for `www`, so the request reaches Cloudflare, and a Redirect Rule named "Redirect from WWW to root" on the `theinitialdraft.com` zone.

### 2. GitHub Actions deploys `master` to the live site and `dev` to the staging site

One workflow, `.github/workflows/deploy.yml`.

- A pull request runs lint, tests and build. Nothing is deployed.
- A push to `master` runs lint, tests and build, then `wrangler deploy`: the live site.
- A push to `dev` does the same, then `wrangler deploy --env staging`: the staging site (decision 4).
- `dev` stays the branch that work merges into. Merging `dev` into `master` is the release.
- Why not Cloudflare's own Git build: lint and build already run in GitHub for pull requests, and one place for both is easier to follow.
- No preview deployment per pull request. Each preview would be a new origin with an empty recent list, and pull requests from forks cannot read the secrets.
- Two deployments of the same branch never run at the same time. A newer push waits for the running one and replaces a push that is still waiting. `master` and `dev` can deploy at the same time.

### 3. Credentials are GitHub repository secrets

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token made from the "Edit Cloudflare Workers" template, limited to the one account, with only: Workers Scripts edit, Account Settings read, Workers Routes edit on the `theinitialdraft.com` zone, User Details read, Memberships read.
- `CLOUDFLARE_ACCOUNT_ID`: the account the Worker belongs to.
- `GOOGLE_CLIENT_SECRET` and `COOKIE_KEY`: the Worker secrets for Google sign-in (decision 0010-5). The deploy step passes them to `wrangler deploy --secrets-file`, which uploads them with the new version and keeps secrets it is not given. When a repository secret is empty or missing, it is left out of the file, the Worker keeps its earlier value, and with no value at all the sign-in endpoints answer 503.
- `STAGING_COOKIE_KEY`: the cookie key of the staging Worker (decision 4). The staging deploy uses it in place of `COOKIE_KEY`, and never falls back to the live key.
- Only the deploy step gets them, and it runs only on a push to `master` or `dev`. Lint, tests, build and pull requests never see them.

### 4. A staging site at `dev.theinitialdraft.com`

- It is a second Worker, `initial-draft-staging`, defined as the `staging` environment in `wrangler.jsonc`. Same code path, same static files, its own custom domain.
- It gets every push to `dev`, so a change can be tried on a real `https` origin with real Google sign-in before it is released.
- It is its own origin. Its recent list, drafts and sign-in cookie are separate from the live site's.
- It has its own cookie key. A fault in unreleased code cannot expose the key that protects the live site's sign-in cookies.
- The live site refuses sign-in requests that come from the staging page: its `POST` endpoints accept only their own origin (decision 0010-4), even though both hosts count as one site for `SameSite` cookies.
- It uses the same Google client as the live site, so it reads and writes the same Google Drive projects. A fault in unreleased code can therefore damage a real project of whoever signs in there. While Google sign-in is in "Testing" status only the listed test users can sign in (decision 0010-6).
- It is public, but asks search engines not to index it: `public/_headers` has a rule for `https://dev.theinitialdraft.com/*` that adds `X-Robots-Tag: noindex`. Cloudflare matches such a rule on the request's host, so the live site does not get the header. The same file is deployed to both Workers.

