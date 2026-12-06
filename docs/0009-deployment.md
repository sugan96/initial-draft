# 0009: Deployment

- Status: accepted
- Date: 2026-12-06

## Context

The app is a static export (decision 0002-5). It needs a public URL, and a deployment that does not depend on anyone's laptop.

## Decisions

### 1. Served by a Cloudflare Worker with static assets only

`wrangler.jsonc` names the Worker `write-script` and points its assets at `out/`, the folder `next build` writes. The Worker has no script.

- Why Workers and not Pages: see decision 0002-5.
- A URL that matches no file gets `404.html` with status 404 (`not_found_handling: "404-page"`).
- `public/_headers` is copied to `out/` by the build, and Cloudflare applies it.
- `wrangler` is a dev dependency, so the lockfile pins the version that deploys.
- The first URL is `write-script.<account subdomain>.workers.dev`. A custom domain is not set up. Adding one later changes the origin, and the recent list and drafts do not follow (decision 0002-4 note).

### 2. GitHub Actions deploys on a push to `master`

One workflow, `.github/workflows/deploy.yml`.

- A pull request runs lint and build. Nothing is deployed.
- A push to `master` runs lint and build, then `wrangler deploy`.
- `dev` stays the branch that work merges into. Merging `dev` into `master` is the release.
- Why not Cloudflare's own Git build: lint and build already run in GitHub for pull requests, and one place for both is easier to follow.
- No preview deployment per pull request. Each preview would be a new origin with an empty recent list, and pull requests from forks cannot read the secrets.
- Two deployments of `master` never run at the same time. A newer push waits for the running one.

### 3. Credentials are GitHub repository secrets

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token made from the "Edit Cloudflare Workers" template, limited to the one account.
- `CLOUDFLARE_ACCOUNT_ID`: the account the Worker belongs to.
- Only the deploy step gets them, and it runs only on `master`. Lint, build and pull requests never see them.
