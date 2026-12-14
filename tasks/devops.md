# DevOps: keeping main safe

## Current state (2026-12-14)

- `main` auto-deploys **two** things on every push: the staging API on Render
  (`ownashop-staging`) and the **production client** on Vercel (`ownashop`,
  ownashop.vercel.app). A bad merge reaches users immediately.
- CI (`.github/workflows/ci.yml`) runs on PRs and pushes: server typecheck +
  97 unit tests, client lint + build.
- `main` has required status checks configured, but admins can bypass them
  (pushes in this session did).
- Render also hosts a production API (`ownashop-api`); how it is deployed is
  not automated by a push to `main` as far as this repo shows.

## Branch strategy

Trunk-based with environment promotion, not a long-lived staging branch:

```
feature branch -> PR -> CI green -> merge to main
main -> auto-deploy STAGING (Render API + Vercel preview)
smoke test passes -> promote the SAME commit to PRODUCTION
```

Why not a staging branch: the tested commit on `staging` is not the commit that
lands on `main` (a merge creates a new commit), and long-lived branches drift.
Promoting the same commit SHA from staging to production removes that gap.

If a `staging` branch is still wanted, automate the merge and never hotfix
`main` directly.

## 1. Lock main (GitHub - do this first)

Repository -> Settings -> Rules/Branches -> protect `main`:

- Require a pull request before merging (1 approval).
- Require status checks: `Server (typecheck + tests)`, `Client (lint + build)`.
- Require branches to be up to date.
- Dismiss stale approvals on new commits.
- Require conversation resolution.
- **Uncheck "Allow bypass" / "Do not allow bypassing the above settings".**
  This is the single highest-value change.

## 2. Stop production from following every push

- Vercel: set an **Ignored Build Step** so docs/server-only commits do not
  redeploy the client. In Project Settings -> Git -> Ignored Build Step use
  `git diff --quiet HEAD^ HEAD -- .` (the command runs in the project root
  directory; confirm the root is `client` before enabling).
- Better: promote production manually after staging passes
  (`vercel promote <deployment-url>`), so production never moves on its own.
- Keep Render `ownashop-staging` on auto-deploy from `main`.

## 3. Strengthen CI before merge

Scaffolding exists as of 2026-12-14:

- Vitest unit tests for consent and onboarding progress run in the client CI
  job (`npm test`).
- `.github/workflows/e2e.yml` runs the Playwright smoke against staging
  (manual dispatch; add `E2E_EMAIL`/`E2E_PASSWORD` repository secrets). It
  covers consent accept/reject/withdraw, keyboard focus on login, and sign-in.

Still to add:

- More e2e flows from `tasks/smoke-test.md` (onboarding resume, invoice
  creation) once a reusable test account exists.
- axe accessibility scan inside the e2e run.
- Optional, non-blocking: `npm audit --omit=dev` report.
- GitHub secret scanning with push protection.

## 4. Database safety

- Snapshot the production database (Atlas) before promoting a release.
- Migrations are expand/contract: add fields, backfill, remove later. Never
  destructive in one release, so an old client cannot break against a new
  schema.
- Seed fixtures for e2e so runs do not create junk accounts.

## 5. Rollback and monitoring

- Render: roll back to the previous deploy. Vercel: instant rollback to the
  previous deployment. Practice both once.
- Uptime check on `/health` with alerting, plus Sentry error-spike alerts.
- Keep the release notes from conventional commits.

## 6. Process

- PR template (`.github/pull_request_template.md`), small PRs, CODEOWNERS for
  `server/` and `client/`.
- Never push secrets; env values live in Render/Vercel only.

## Rollout order

1. This week: protect `main` without bypass, require the existing checks.
2. Next: e2e smoke + axe + client unit tests on every PR.
3. Then: promotion workflow (main -> staging automatic, production from a
   verified commit with one approval) and a DB backup step in the release
   runbook.
4. Ongoing: rollback drill, alerting, keep `tasks/smoke-test.md` current.
