# Pull request preview channels

Reviewers can open a pull request in the browser before it is merged into `staging`. After `unit`, `build`, and `functions-lint` succeed, GitHub Actions builds the app with the **staging** Vite config and deploys `dist/` to a Firebase Hosting preview channel on the **staging** project only.

Live staging (`https://vailo-staging.web.app`) and production are not updated by pull requests.

## What gets deployed

| Item | Value |
| --- | --- |
| Trigger | `pull_request` `opened` / `synchronize` / `reopened` |
| Source | Branches in this repository (forks are skipped) |
| Firebase project | `vailo-staging` (`.firebaserc` alias `staging`) |
| Channel id | `pr-<pull request number>` |
| Expiry | 7 days, refreshed on each successful preview deploy |
| Credentials | Same staging secrets as `.github/workflows/deploy-staging.yml` (`GCP_SA_KEY_STAGING` and the `STAGING_*` Vite secrets) |
| Comment | One PR comment, updated on new pushes |

The workflow is `.github/workflows/preview-staging.yml`, called from `.github/workflows/test.yml`. The deploy helper is `scripts/deployHostingPreview.mjs`. It refuses the `live` channel and any project other than staging.

## Hosting rewrites and Cloud Functions

`firebase.json` rewrites `/api/*` to Cloud Functions and SPA routes to `/app/index.html`. Preview channels use that same Hosting config.

On a staging preview URL:

* SPA rewrites work the same way as on live staging.
* `/api/*` rewrites call the Cloud Functions **already deployed to `vailo-staging`**. Preview deploys Hosting only; they do not deploy Functions, Firestore rules, or Storage rules.
* Callable Functions are invoked by the Firebase JS SDK against the staging project. They are not tied to the live Hosting hostname.
* Same-origin `/api/*` requests from the preview host reach those staging Functions through the Hosting rewrite. Browser CORS allow-lists on some HTTP functions currently mention `vailo.app` and localhost; that matters only if a page calls the Function URL directly instead of the Hosting rewrite.

A preview is the PR's frontend plus the **current staging backend**. Backend changes in the PR show up on live staging only after merge and the usual staging deploy.

## Firebase Auth and sign-in

The staging build sets `authDomain` to `vailo-staging.firebaseapp.com`. Admin sign-in is email/password.

Firebase Auth authorized domains do **not** accept a wildcard such as `*.web.app`. Each preview channel is served from a unique host:

`https://vailo-staging--pr-<number>-<hash>.web.app`

`firebase hosting:channel:deploy` tries to add that exact host to the staging project's authorized domains (unless `--no-authorized-domains` is passed). The GitHub Actions service account therefore needs permission to update Firebase Auth config, typically **Firebase Authentication Admin** (`roles/firebaseauth.admin`), in addition to Hosting deploy rights.

If that sync fails, the CLI still reports a successful Hosting deploy and logs `Unable to add channel domain to Firebase Auth`. The PR comment notes the failure. Sign-in on the preview URL can then fail with `auth/unauthorized-domain` until Paschalis either:

1. Grants the staging deploy service account permission to update Auth authorized domains, or
2. Adds the preview host in Firebase Console → Authentication → Settings → Authorized domains.

Password-reset emails only honour a small origin allow-list (`vailo-staging.web.app`, `vailo.app`, localhost, and the Firebase `*.firebaseapp.com` hosts). A reset requested from a preview URL falls back to the live staging origin.

Guest-portal links and QR codes in the preview build still use `VITE_GUEST_PORTAL_ORIGIN=https://vailo-staging.web.app`.

## What Paschalis may need to confirm

* `GCP_SA_KEY_STAGING` (and the other staging Vite secrets) are available to pull-request workflow jobs. They already deploy live staging from `staging`. This repo's `staging` GitHub environment has no required reviewers.
* The staging service account can create Hosting preview channels (`firebasehosting.sites.update`, included in Firebase Hosting Admin).
* The same account can add Auth authorized domains, or preview sign-in needs a manual domain entry.
* If the Maps JavaScript key is HTTP-referrer restricted, add the preview host pattern used by channel URLs.

Do not add production credentials to the preview workflow.
