# Release checklist (R5)

Copy this file to `docs/releases/YYYY-MM-DD.md`, fill it in, and commit it with
the release. Every line needs a tick or a written reason. Do not deploy with an
unticked line and no reason.

- **Release date:**
- **Commit SHA being deployed:**
- **Previous release SHA (for rollback):**

## Before deploying

- [ ] CI is green on the exact commit being deployed (Actions tab, the push run on `main`), not only on its pull request.
- [ ] Branch protection on `main` requires the Backend and Frontend checks before a merge.
- [ ] The latest QA report in Notion was run on this commit, or on one with no code changes since, and its verdict is ship. If not, every open Blocker and Critical has a written owner decision here:
- [ ] Every migration since the previous release passed `npm run migrations:check` and has a rollback plan in its pull request. List them:
- [ ] Production config is set: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DATABASE_URL`, `TRUST_PROXY`, SMTP settings, `NODE_ENV=production`, `PROXY_SHARED_SECRET` (same value on Vercel and Render), `ENFORCE_CONSENT=true`, and `ENABLE_API_DOCS` unset or `false`.
- [ ] `npm audit --omit=dev --audit-level=high` is clean in `apps/backend`, and `npm audit --audit-level=high` in `apps/frontend` (CI runs both).
- [ ] Changelog written in plain language below.
- [ ] Rollback plan: the previous build artefact is kept, and the database backup taken before this deploy is named here:

## Changelog

-

## After deploying (smoke test)

CI's "Browser smoke test (Playwright)" job runs these steps in a real browser at
desktop and phone width on every pull request, against a fresh CI database.
On the live site, still do them by hand with a test account.

- [ ] `GET /api/v1/health` answers 200.
- [ ] Log in with a test account.
- [ ] Add an entry, see it in History, and check Home's In and Out change by its amount.
- [ ] Log out, and check the old session can no longer load Home.

## Rollback

1. Redeploy the previous build artefact (SHA above).
2. If this release ran migrations that the previous build cannot work with, restore the backup named above, or run the rollback steps from each migration's pull request.
3. Record what happened at the end of this file.
