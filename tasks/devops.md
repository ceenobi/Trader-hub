# DevOps: keeping main safe

## Current state (2026-12-27)

- **Two long-lived branches:** `staging` is integration, `main` is production.
  - `main` auto-deploys the production API on Render (`ownashop-api`,
    `ownashop-prod`) and the Vercel production deployment (`ownashop`,
    `https://ownashop.vercel.app`).
  - `staging` auto-deploys the staging API on Render (`ownashop-staging`,
    `ownashop_staging`) and the Vercel preview deployment from the `staging`
    branch (`ownashop`, dedicated preview domain
    `https://ownashop-preview.vercel.app`).
- One Vercel project (`ownashop`) handles both production and staging. A
  branch-scoped Preview env var sets `VITE_API_URL` for `staging` to the
  staging Render API. The separate `ownashop-staging` Vercel project is retired
  (deletion pending dashboard confirmation).
- Vercel Authentication (`ssoProtection`) is disabled on `ownashop` so the
  public staging preview domain is reachable; feature-branch preview URLs are
  public too. Never put secrets in `VITE_*`.
- CI (`.github/workflows/ci.yml`) runs on PRs and pushes to `staging`, `main`,
  and `master`: server typecheck + tests, client lint/build.
- `main` is protected: pull requests, required status checks, linear history,
  and enforced for admins. `staging` is currently unprotected.

## Branch strategy

```
feature branch -> PR into staging -> CI green -> squash merge into staging
staging -> auto-deploy Render staging + Vercel staging branch -> smoke test
staging -> promotion PR into main -> CI green -> squash merge into main
main -> auto-deploy Render production + Vercel production
merge main back into staging immediately after every promotion
hotfix: branch from main -> PR into main -> squash merge -> merge main back into staging
```

Keep `staging` and `main` in sync immediately, never by long-lived divergence.
The owner chose a dedicated `staging` branch; commits reach production only
through a reviewed `staging` -> `main` promotion PR. Squash feature PRs into
`staging`, and squash promotion PRs too: `main` enforces linear history so
merge commits are rejected there. Immediately after every promotion or hotfix
on `main`, merge `main` back into `staging` so `main` is an ancestor of
`staging` again and the next promotion PR contains only new staging changes;
the sync merge commit stays on `staging` and is flattened by the next squash
promotion. CI runs on both branches and every PR.

## 1. Lock main and staging (GitHub - do this first)

Repository -> Settings -> Rules/Branches -> protect `main` and `staging`:

- Require a pull request before merging (1 approval).
- Require status checks: `Server (typecheck + tests)`, `Client (lint + build)`.
- Require branches to be up to date.
- Dismiss stale approvals on new commits.
- Require conversation resolution.
- **Uncheck "Allow bypass" / "Do not allow bypassing the above settings".**
  This is the single highest-value change.

## 2. Environment promotion

- Vercel: production only follows `main`; staging follows the `staging`
  branch. Keep the project's Ignored Build Step (`git diff --quiet HEAD^ HEAD -- .`
  in the `client` root) so docs/server-only commits do not rebuild the client.
- Render: `ownashop-staging` auto-deploys `staging`; `ownashop-api`
  auto-deploys `main`. Render API service updates do not deploy by themselves;
  push to the branch or trigger a deploy after changing branch/env settings.
- Promote by merging `staging` into `main`; smoke staging before merging.
- Vercel's `staging` preview domain `https://ownashop-preview.vercel.app` is
  public only because project-level `ssoProtection` is off. To restore private
  previews later, assign a custom branch domain to `staging` and re-enable
  Vercel Authentication with "all except custom domains".

## 3. Strengthen CI before merge

In place:

- Vitest unit tests run in the client CI job (`npm test`).
- `.github/workflows/e2e.yml` runs the Playwright smoke against staging
  (manual dispatch; add `E2E_EMAIL`/`E2E_PASSWORD` repository secrets). It
  covers consent accept/reject/withdraw, keyboard focus on login, and sign-in.
  It points at the same staging Render API.
- CI runs on pull requests and pushes to `staging`, `main`, and `master`,
  cancelling superseded runs.

Still to add:

- More e2e flows from `tasks/smoke-test.md` (onboarding resume, invoice
  creation) once a reusable test account exists.
- An automated staging smoke after `staging` deploys (health + bundle API URL).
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

1. Done (2026-12-27): single Vercel `ownashop` project; `staging` branch created
   from `main`; Render staging tracks `staging`; branch-scoped staging
   `VITE_API_URL`; CI triggers on `staging`; staging client verified against
   the staging API. Merged via PR #121, #124, and #125; production is live on
   `main` at `e3e49fa` and staging on `staging` at `b54c3de`.
2. Pending owner action: delete the retired `ownashop-staging` Vercel project
   from its Delete Project dashboard page, then confirm only `ownashop`
   remains.
3. Next: protect `main` and `staging` without bypass; require existing checks.
4. Then: automated e2e smoke + axe on every staging deploy and a DB backup
   step in the release runbook.
5. Ongoing: rollback drill, alerting, keep `tasks/smoke-test.md` current.
