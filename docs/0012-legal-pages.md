# 0012: Privacy policy and terms of use

- Status: accepted
- Date: 2026-12-21

## Context

The owner asked: "write the privacy policy page and a terms". Two reasons:

- Writers who connect Google Drive should be told plainly what happens to their data.
- Google sign-in is in "Testing" status (decision 0010-6). To publish it to everyone, Google asks for a homepage on a verified domain that describes the app and links to a privacy policy, and for a privacy policy on the same verified domain that "must comprehensively disclose how your app accesses, uses, stores, or shares Google user data" (https://support.google.com/cloud/answer/13806988). The OAuth consent screen also takes a terms of service link.

## Decisions

### 1. Two static pages

- `/privacy` (privacy policy) and `/terms` (terms of use), static pages of the App Router in a route group, `app/(legal)/`. Each sets its own title and description with the `metadata` export.
- One layout for both, `app/(legal)/layout.tsx`: the home header (app mark and name, which link to `/`), one text column, and the site footer.
- The home screen has a quiet footer line with both links in every layout: local folders, Google Drive only, first visit and phone width. Each place that offers "Connect Google Drive" has a short line that links to the privacy policy. The project screen does not change.
- The home footer also says what the app is and why it asks for Google Drive: "Initial Draft is a screenplay editor for movie scripts. Connecting Google Drive lets it keep your projects in your own Google Drive, where it can open only the files it creates." Google's brand verification asks the homepage to describe the app and the purpose of the data request, "visible to users without requiring them to log-in" (https://support.google.com/cloud/answer/13807376). The footer is the one part that is in the static `index.html`, in the loading state and in every home layout, so the text is readable without JavaScript and does not move the screen above it. A screen does not repeat these sentences. The legal pages have the links only.
- The links have real `href` values in the HTML, so they work without JavaScript and crawlers can follow them. Before this decision the home page rendered nothing on the server (`useSupported()` is `null` in the static build), so `index.html` had no visible content. The home page now renders the header and the footer on the server, so the static `index.html` holds the links.
- The Content-Security-Policy line grew from 798 to about 1,660 characters, because each page adds its own inline script hashes. Cloudflare's limit is 2,000 (decision 0002-5), and one page costs about 430, so another page does not fit. Before one is added, the hashes need another approach, for example a policy per path.
- Design: `docs/design/legal/privacy.html`, `docs/design/legal/terms.html`, `docs/design/home/legal-footer.html`.

### 2. The facts come from the code

Every factual sentence in the privacy policy is checked against the code that makes it true: `worker/auth.ts` (sign-in, cookies, logs, revoke), `worker/crypto.ts` (cookie encryption), `app/storage/drive.ts` and `app/storage/google.ts` (Google endpoints, scope, account email, token in memory), `app/storage/recent.ts` and `app/project/drafts.ts` (IndexedDB), `app/layout.tsx` (fonts built into the app), `public/_headers` (the Content-Security-Policy lists every origin a page can reach). A sentence that no code backs is not written.

- Rule: a change to what the app stores, sends, logs, or to its cookies (`worker/`, `app/storage/`, `app/project/drafts.ts`, `public/_headers`) updates the privacy policy in the same branch. `CLAUDE.md` says so, because every contributor and agent reads it.
- The privacy policy includes Google's Limited Use sentence. Google requires it for sensitive and restricted scopes only, and `drive.file` is non-sensitive, so it is not required here. It is included because it is true of the app and reviewers look for it.

### 3. Operator details are constants

- `app/legal/operator.ts` exports `OPERATOR_NAME`, `CONTACT_EMAIL`, `OPERATOR_COUNTRY` and `EFFECTIVE_DATE`. Both pages use them.
- The owner gave the values on 2026-12-22: Sugan, `suganviki@gmail.com`, Singapore. The owner chose to publish this address. The pages show it as a `mailto:` link.
- A unit test fails if a constant is empty or is a placeholder in capitals, so a placeholder cannot ship.
- `EFFECTIVE_DATE` changes with every change to the text of either page.
- The privacy policy promises that a change to how the app uses Google data is announced in the app and agreed to first. Google's user data policy requires it (https://developers.google.com/terms/api-services-user-data-policy). Such a change needs a notice in the app.

### 4. Not legal advice

- The text was written from the code, not by a lawyer. It states facts about the app and short, standard terms.
- Before the pages are relied on, a lawyer should review the terms (warranty, limitation of liability, governing law) and whether the privacy policy meets the law of the operator's country and of the writers' countries (for example the GDPR for writers in the EU).
