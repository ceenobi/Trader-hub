# API root route — 2027-01-02

Branch `fix/api-root-route` from `staging`. Root probes (`GET /`) hit the API
origin with no matching route, and `sendErrorResponse` logged the 404 at error
level (Render logs noise after deploys).

- [x] Add `GET /` before request logging, returning `{ status: "success", message: "Ownashop API" }`; `/health` remains the liveness check.
- [x] Add root assertion to `http-core.integration.test.ts`; verify typecheck + tests.
- [ ] CI / PR / merge.

# Yarn migration — 2027-01-01

Branch `chore/yarn` from `staging`. Replace npm with Yarn 4 (Berry, 4.18.0) in
`server/` and `client/` as two independent packages (no workspaces). Preserve
the no-arbitrary-install-scripts policy with Yarn's `dependenciesMeta.built`
allowlist (`bcrypt`, `esbuild`); Yarn 4 blocks other build scripts by default.
Historical notes (`tasks/` plans, `Guide.md`, `Progress.md`) stay untouched.

## Server
- [x] `server/package.json`: add `packageManager: yarn@4.18.0`; move `overrides` → `resolutions`; replace `allowScripts` with `dependenciesMeta.built` for bcrypt + esbuild; `qstash` script → `yarn dlx`.
- [x] Add `server/.yarnrc.yml` (`nodeLinker: node-modules`, `enableScripts: false`); replace `package-lock.json` with `yarn.lock`; fresh `node_modules` from Yarn.
- [x] Verify `yarn install --immutable`, `yarn typecheck`, `yarn test` (integration tests skip without `TEST_MONGO_URI`). Result: typecheck pass; tests 240 pass / 54 skipped / 0 fail.

## Client
- [x] `client/package.json`: add `packageManager: yarn@4.18.0`.
- [x] Add `client/.yarnrc.yml`; replace `package-lock.json` with `yarn.lock`; `playwright.config.ts` webServer → `yarn dev`.
- [x] Verify `yarn install --immutable`, `yarn lint`, `yarn test`, `yarn build`. Result: lint 0 errors (2 pre-existing warnings), tests 210/210, build pass.

## CI & infra
- [x] `.github/workflows/ci.yml`: `corepack enable` after setup-node, drop npm cache keys, `yarn install --immutable` (allowlisted builds run automatically; drop the separate rebuild step), yarn commands, no `--` before script flags.
- [x] `.github/workflows/e2e.yml`: same swap (`yarn install --immutable`, `yarn playwright install`, `yarn test:e2e`).
- [x] `.gitignore`: ignore Yarn state (`**/.yarn/*` with standard exceptions; nested packages need the `**/` prefix).

## Docs & agent references
- [x] README.md, CONTRIBUTING.md, DEPLOY.md (Render build command → `corepack enable && yarn install --immutable`), AGENTS.md, `.github/pull_request_template.md`.
- [x] `.opencode/agents/*.md` (+ global copies); server script header comments, admin-grant usage text, http-harness comment.

## Verification & handoff
- [x] Compare top-level resolved versions against the old package-lock; confirm `minimatch` resolution honoured; confirm only bcrypt + esbuild ran build scripts.
  - Lockfiles were converted via the old `package-lock.json` → Yarn v1 format → Yarn 4 migration, preserving exact versions (fresh resolution would have drifted 80 server / 162 client packages). Only server `minimatch` 11.0.28 → 11.0.33 (+ its `@isaacs/nonrecursive-glob-match` / `picomatch` deps) moved because the `resolutions` override re-resolved within `^11.0.28`; client minimatch stayed 11.0.12.
  - Yarn install built only `bcrypt` and `esbuild` (server); client blocked `core-js` build script (`enableScripts: false`). A failed fresh-resolution install was discarded and replaced with the migrated lock.
- [x] Reviewer round; record decision in `.agents/memory/decisions.md`; note Render dashboard build command + Vercel post-merge checks.
  - Reviewer verdict: PASS (no Critical/Required findings). Nits: corrected client `.yarnrc.yml` and CI install comments to remove the mistaken esbuild reference (client uses rolldown/oxc platform binaries); Yarn caching intentionally omitted; client minimatch 11.0.12 is inherited from the previous client lockfile / no server override applied there.

## Review

- **Lockfile conversion evidence:** temp dir converted `HEAD` `package-lock.json` files to v1 and `yarn@1.22.22 import`; Yarn 4 migrated both to format `__metadata.version: 10` / `cacheKey: 10c0`. Comparison against old lockfiles: all previously locked versions preserved except server `minimatch` 11.0.28 → 11.0.33 (+ `@isaacs/nonrecursive-glob-match` 1.1.13 → 1.1.15, added `picomatch` 4.0.7) from `resolutions: minimatch ^11.0.28`; client minimatch remains 11.0.12. Yarn 4 lock adds benign platform/patch entries (`fsevents` patch, etc.).
- **Security evidence:** `enableScripts: false` in both packages; only `bcrypt` and `esbuild` have `dependenciesMeta.built: true` (server); install output shows only those two built; client blocked `core-js` script. `yarn install --immutable` passes in both packages.
- **Verification:** server `yarn typecheck` pass; `yarn test` 240 pass / 54 skipped / 0 fail; client `yarn lint` 0 errors (2 pre-existing warnings), `yarn test` 210/210, `yarn build` pass. Workflow YAML parses for all `.github/workflows/*.yml`.
- **Handoff / post-merge:** update Render `ownashop-api` and `ownashop-staging` Build Command to `corepack enable && yarn install --immutable` and Start Command to `yarn start` (Node 22 for Corepack); confirm Vercel client build succeeds from `client/yarn.lock` (default install or set `yarn install --immutable` if custom). Nothing committed or pushed yet — changes are in the working tree on `chore/yarn`.

# Paused — Prembly onboarding blocker (2027-01-01)

Tiered KYC verification is shipped to `staging` (PR #147), but Prembly signup is paused while the
owner sorts out a company email. Prembly requires a company-domain email; `ownashop.com` currently
has no MX records, so there is no working mailbox on that domain yet.

- [ ] Owner: obtain a company-domain email address (options: Zoho Mail free or Google Workspace on
      `ownashop.com`; or ask Prembly whether a personal email + founder/business details is accepted
      during onboarding; confirm whether CAC/company registration is also required).
- [ ] Complete Prembly onboarding and set `PREMBLY_SECRET_KEY` on Render (staging uses `test_sk_`,
      production uses `live_sk_`; malformed keys fail startup by design). Then run the Tier 1
      verification staging smoke test.
- Launch note: until the key is set, Tier 1 verification submissions return `503` without consuming
  attempts; threshold warnings and the online-checkout cap still work.

# Beta readiness — 2027-01-01

Branch `feat/beta-readiness` from `staging` at `1054b4e`; plan packet in
`tasks/beta-readiness-plan.md`. PR #149 merged into `staging` at `085cd88`;
staging live and safe staging smoke passed (2027-01-01). Production promotion
awaits explicit owner approval.

Goal: make beta launch safe to operate and truthful without publishing unfinished legal terms;
ship the versioned beta agreement gate default-off with an empty approved catalog.

## Disclosures and status docs
- [x] `PRIVACY.md` + `/privacy`: optional AI order capture via OpenCode inference API (DeepSeek
      extraction, Whisper transcription; deployment-configured and owner-enabled; photos not
      stored server-side), offline device-storage scope (no cached server invoice list/details),
      beta acceptance evidence; KYC wording preserved.
- [x] `/cookies` IndexedDB row + Help FAQ clarify no server invoice list/detail cache; offline
      scope recorded as final in `tasks/beta-readiness.md`; monitoring item marked done from
      `tasks/operations-runbook.md` §6; mailbox/MX and real dispute remain open.

## Beta agreement gate (default off)
- [x] Server catalog/resolver: `server/src/libs/beta-agreement.ts` (empty immutable catalog,
      throws on unknown/mismatched configured version), optional `BETA_AGREEMENT_VERSION` env
      validated at startup (`keys.ts`), `.env.example` documented.
- [x] Public `no-store` `GET /v1/legal/beta-agreement` (service/controller/route, mounted in
      `app.ts`); returns `{ enabled: false }` while off or exact approved document while active.
- [x] Models: optional `betaAgreementVersion`/`betaAgreementAcceptedAt` on user and invitation.
- [x] Registration: bounded optional field in schemas; service validates before account lookup
      (`400`, required message) and stores evidence only for new users; duplicates don't overwrite.
- [x] Invites: strict schema field; validates before claim/user creation on every path (existing
      account, already member, new account); atomic claim with evidence; release unsets evidence;
      existing-user and already-member paths update user with the same timestamp; export includes
      user + invitation evidence.
- [x] No bypasses: Express guard (`middlewares/beta-agreement-auth.middleware.ts`) permanently
      blocks `/api/auth/organization/*` plugin endpoints and, while active, rejects direct
      `sign-up/email`, OTP sign-in/send, social sign-in and OAuth callbacks with `403 no-store`;
      `emailOTP` sets `disableSignUp: true`, organization plugin disables create/accept/invite
      hooks, Google provider omitted server-side, `/v1/auth/providers` returns `google:false`.
- [x] Client: legal query/types, `BetaAgreementConsent` component (checkbox, version/effective
      date, loading/error retry, hidden when disabled), register + both invite branches require
      consent and send version, Google hidden unless gate known off, `/beta-agreement` page/route
      with SEO states.
- [x] Tests: server unit (`beta-agreement.test.ts` 6/6, `auth-providers.test.ts` 2/2),
      integration suite registered for CI, client consent-version helper + schema tests.

## Verification and rollout
- [x] Server `npx tsc --noEmit -p src/tsconfig.json`; server suite 240 pass / 0 fail / 54
      integration skipped locally (Mongo DNS).
- [x] Client `npm test` (210/210), `npm run lint` (0 errors, 2 known warnings), `npm run build`.
- [x] Docs: `Progress.md`, `Guide.md`, `DEPLOY.md`, `PRIVACY.md`, `tasks/beta-agreement.md`,
      `tasks/beta-readiness.md`, `tasks/smoke-test.md` §6, `.agents/memory/decisions.md`.
- [x] Independent reviewer pass (PASS; required consent-version staleness fix and provider/test
      isolation nits closed).
- [x] Commit `49d5293` (exclude `AGENTS.md`); PR #149 into `staging`; CI green (server typecheck + integration tests, client lint/build, client e2e smoke, GitGuardian).
- [x] Deploy staging (`085cd88`, CI green) and run safe staging beta smoke (temporary trader +
      Paystack test mode) in `tasks/smoke-test.md` §6; record non-sensitive results (passed
      2027-01-01; gate off; checkout/webhook/duplicate/cleanup verified; gate-active checks
      deferred until counsel-approved copy).
- [ ] Production promotion after explicit owner approval (gate remains off; empty catalog).
- [ ] Beta agreement activation review (owner + counsel): supply final approved wording,
      immutable version identifier and effective date; resolve `[OWNER]`/`[LEGAL]` markers; add
      the catalog entry while the env var is still unset; run gate-active staging smoke
      (checkbox/evidence, `400` on missing/wrong version, Google hidden/blocked); then activate
      staging first and production only after explicit owner approval. Gate stays off in the
      meantime. See `tasks/beta-agreement.md` and `DEPLOY.md`.

# Tiered KYC verification v1 — 2026-12-29

PR: #147 (`feat/kyc-verification` → `staging`). Merged to `staging` at `1054b4e`; staging deploy
and API smoke 12/12 passed; production promotion pending.

Goal: threshold-triggered trader verification without turning KYC into a signup
gate. v1 covers the threshold foundation plus Tier 1 (BVN/NIN via Prembly) and
admin manual review. Tier 2 (₦75m), CAC and proof-of-address are deferred.

## Product rules (confirmed)
- Not a signup gate; informal and registered traders supported.
- Tier 1 threshold: ₦25m lifetime successful online collections per business
  (`2_500_000_000` kobo); warning at 80% (₦20m, `2_000_000_000` kobo) by
  in-app notification + email. Tier 2 at ₦75m is deferred.
- Count successful online collections from applied invoice-payment webhooks,
  regardless of later refunds/chargebacks. At the cap, block new online
  checkouts (at cap or when the checkout pushes cumulative past cap) and fall
  back to bank transfer with the existing paused-payments wording. Cash,
  manual payments, invoices, offline capture and bank transfer keep working.
- Manual-review cases can be decided by both `admin` and `super_admin`
  (`requireAdminCapability`, not super-admin-only).
- Provider: Prembly behind an adapter; `PREMBLY_SECRET_KEY` prefix
  `test_sk_`/`live_sk_` selects mode; base `https://api.prembly.com`, header
  `X-API-Key`. Never store/log/return raw BVN/NIN or provider records/photos.
  Store result, provider reference, masked last 4 digits only.
- Update `/privacy`, `PRIVACY.md`, `.env.example` in the same release.

## Server — foundation
- [x] Add `onlineCollectionsKobo` (default 0, min 0), `verificationTier`
  (0/1, default 0) and warning marker to `Tenant`; pure threshold helpers +
  tests.
- [x] Increment `onlineCollectionsKobo` atomically inside the invoice-payment
  webhook transaction only when applied; send the 80% in-app notification +
  email once after commit (deduped), and never warn again once verified/progressed.
- [x] Shared cap gate applied in `getPublicInvoiceService` (public page transfer
  fallback) and before pending-payment creation/provider work in
  `initializeInvoicePaymentService`, returning the 403 paused-style message.

## Server — Tier 1 verification + admin review
- [x] `VerificationSubmission` model with masked ID, status state machine,
  provider reference, mismatch reason, attempts/window, review fields; no raw
  ID or provider payload.
- [x] Prembly adapter: timeout, bounded retry for retryable codes/network,
  unique idempotency key per attempt, response-code mapping, name/DOB
  normalization; configurable/mockable for tests; provider-not-configured is
  a 503-style error, not a rejection.
- [x] Owner-only submission/status routes with strict Zod validation, attempt
  cap (~3 failed tries/24h), state transitions (`unverified → pending →
  verified / rejected / manual_review`), audit rows, in-app + email outcomes.
- [x] Admin list/detail/review routes for both staff roles, strict validation
  with reason/confirmation, idempotent decisions, audit + trader notify.
- [x] Add KYC audit actions (each in exactly one group), notification types +
  category (update count test), optional Prembly env keys.
- [x] Add masked verification submissions to owner account export and tenant
  account deletion, and cover the model in the account-deletion integration test.
- [x] Release orphaned `pending` submissions after 10 minutes so a crashed
  provider call can never permanently block resubmission.

## Client + docs
- [x] Verification settings page/nav/route with tier/cap/warning status,
  BVN/NIN form, privacy copy, status/result states, API hooks/types/schemas.
- [x] Public bill transfer-fallback copy + tests; admin business detail
  verification card + review UI for both staff roles.
- [x] Update notification labels/types, `/privacy`, `PRIVACY.md`,
  `.env.example`, `Progress.md`, `Guide.md`, memory decisions/lessons.

## Verification
- [x] Pure unit tests (thresholds, Prembly mapping/normalization, invoice-page
  fallback, notifications/audit) + integration tests (gating/counting,
  verification submit/retry/manual review, admin review access) registered in
  `server/package.json`.
- [x] `cd server && npx tsc --noEmit -p src/tsconfig.json`; server tests;
  client `npm run lint`, `npm test`, `npm run build`.
- [x] Independent reviewer pass before reporting done. Verdict first round:
  CHANGES; all Required and Nit findings fixed: legacy-tenant warning query
  (`verificationTier: { $ne: 1 }`) + legacy test, privacy copy matches the
  actual Prembly flow (only ID number sent; name/DOB compared locally),
  approve-dialog hint reworded to internal note, Prembly key-prefix startup
  validation + docs, empty `00` record → provider error, verified-transition
  guard + uniform `verification_submitted` audit, admin table 44px buttons,
  admin-reject attempt assertion. Also completed from self-review: stale
  `pending` cleanup, POST verification rate limit, account export/delete
  assertions, UI rejection toast, email copy.

# Admin support actions (Phase 3) — 2026-12-29

Super-admin-only local-record repairs: failed webhook local replay, failed
email retry/requeue, subscription reconcile and apply-payment. No provider API
calls; strict Zod validation, required reason + exact confirmation, idempotent
`{ changed }`, no-op-safe, one audit row per actual change.

## Server
- [x] Add `webhook_event_retried`, `email_queue_retried`, `subscription_repaired` audit actions to `AUDIT_GROUPS.platform`.
- [x] Add strict Zod param/body schemas for the four Phase 3 routes.
- [x] Services: `admin-webhook-retry.service.ts`, `admin-email-retry.service.ts`, `admin-subscription-repair.service.ts` with safe selects, atomic conditional updates, local-only replay and service-owned audit row.
- [x] Controller handlers and routes `POST /v1/admin/webhook-events/:eventId/retry`, `/email-queue/:emailId/retry`, `/businesses/:tenantId/subscription/reconcile`, `/businesses/:tenantId/subscription/apply-payment` with `requireSuperAdminCapability` and `no-store`.
- [x] Integration suite `admin-support-actions.integration.test.ts` registered in `package.json` test script; server typecheck clean.

## Client
- [x] Mirror types and strict Zod schemas.
- [x] `lib/admin-support.ts` helpers/configs/eligibility/drift mirror + `admin-support.test.ts`.
- [x] API hook `useAdminSupportAction` invalidating only affected admin queries; shared `SupportActionDialog` with reason counter, confirmation, pending and stale-auth handling.
- [x] Operations page email requeue/retry-now actions; webhook events panel local retry actions and read-only reasons; business detail Subscription repair card with drift note and super-admin actions.
- [x] Client `npm run lint`, `npm test` (190/190), `npm run build` pass.

## Review fixes
- [x] Webhook replay uses processor `localOnly` mode so QStash cancel, analytics, notifications, receipt email and the processor audit row are skipped; pending-first lookup and exact no-op wording; `paidAt = event.createdAt`.
- [x] Email retry loops on lost races, raises `maxRetries` to at least 1 on requeue, and reports counters accurately.
- [x] Apply-payment claims exact pre-state (status/plan/period/reference/willRenew/cancelledAt), clears stale trial/dunning workflow run IDs, and docs/UI copy now match webhook-activation renewal semantics.
- [x] Client drift hint returns null when reconcile changes nothing so the card shows the missing-trial-end repair copy.
- [x] Server integration assertions for suppressed side effects, pending-invoice fallback, zero-budget requeue; client tests/lint/build and server focused integration tests re-run clean.

## Verification & handoff
- [x] Update `Progress.md`, `DEPLOY.md`, `.agents/memory/decisions.md`/`lessons.md`, plan status.
- [x] Review, commit (exclude `AGENTS.md`), open PR into `staging`, wait CI, squash merge (PR #140, `32e5a13`).
- [x] Verify Render `ownashop-staging` + Vercel preview deploy and live staging smoke (super admin, no secrets printed; 22/22 staff + 15/15 Phase 3 checks).
- [x] Production promotion (owner-approved): PR #142 CI/CodeQL green and squash-merged to `main` at `f43f199`; `main` synced back into `staging` at `c84d5a4`.
- [x] Verify Render production `ownashop-api` + Vercel production live at `f43f199`; production probes and 15/15 safe Phase 3 smoke passed; production bundle includes Phase 3 chunk and targets only the production API.
- [x] Owner follow-up completed 2026-12-29: production super-admin password rotated, TOTP activated in an owner-controlled authenticator app, and local production temp credential files deleted.

# Admin staff management — 2026-12-28

Platform staff directory and super-admin-only staff management in `/admin/staff`,
built on `feat/admin-staff-management`, verified on staging, and promoted to
production.

## Server
- [x] Add `admin_staff_listed`, `staff_created`, `staff_promoted`, `staff_demoted`, `staff_suspended`, `staff_restored`, `staff_sessions_revoked`, `staff_two_factor_reset` audit actions to `AUDIT_ACTIONS` and `AUDIT_GROUPS.platform`.
- [x] Extend `grantAdmin` with optional actor attribution, `existingAccount: "refuse"`, `auditAction`, and returned `userId`; keep CLI behavior unchanged.
- [x] Staff service (`admin-staff.service.ts`): safe list DTO (role + zero member rows, search/role/status filters, pagination), create with one-time password returned once, promote/demote, suspend/restore, revoke sessions, reset 2FA; idempotent `{ changed }`, last-super-admin and self-action guards, single audit row per actual change with actor/IP/user-agent.
- [x] Staff controller + routes `/v1/admin/staff` (GET/POST) and `/v1/admin/staff/:userId/{promote,demote,suspend,restore,revoke-sessions,reset-2fa}`: reads for both staff roles, mutations `super_admin` only, strict Zod param/body/query schemas, `no-store`, never log/return credentials except the one-time password in the create response.
- [x] Integration test `admin-staff.integration.test.ts`: access matrix, validation, safe DTO/no secrets, create/duplicate/trader refusal, filters/pagination, promote/demote, suspend/restore, session revoke, 2FA reset, idempotency/no-op audit, self and last-super-admin protections; register in `package.json` test script.

## Client
- [x] Types + API hooks/query keys (`admin/staff`), mutations invalidating only staff + admin audit queries; super-admin error classifier reuse.
- [x] Helpers/config in `lib/admin-staff.ts` + filter parsing/building in `lib/admin.ts`; mirror strict Zod schemas in `lib/validations.ts`; tests in `lib/admin-staff.test.ts` / `lib/admin-filters.test.ts`.
- [x] `/admin/staff` page (lazy route, `noindex` SEO, nav item): filters, table/mobile cards, read-only notice for `admin`, create dialog showing the one-time password once (never stored/logged), manage dialog with confirmations and pending states, 44px targets.
- [x] Include pre-existing `client/src/App.tsx` toaster change in the commit; leave `AGENTS.md` untouched/out of commits.

## Verification & handoff
- [x] Server `npx tsc --noEmit -p src/tsconfig.json`, focused staff tests, full server suite, client lint/tests/build.
- [x] Commit (excluding `AGENTS.md`), open PR into `staging`, CI green, squash merge, verify staging deploy, run live staging staff-management smoke (no credentials printed).
- [x] Update `DEPLOY.md`, `Progress.md`, `.agents/memory/decisions.md`.
- [x] Promote to `main` with owner approval.

## Production promotion
- [x] CodeQL alerts fixed in PR #137 (`12a5b90`) with linear email validation in `grantAdmin` and literal-string staff list filters; CodeQL green.
- [x] Promotion PR #136 squash-merged to `main` at `7f9f421` with all checks green; `main` merged back into `staging` at `6e6c0bf`.
- [x] Render production `ownashop-api` and Vercel production READY at `7f9f421`; Render staging live at `6e6c0bf`; staging smoke re-passed 22/22.
- [x] Production probes: `/health` 200, `/admin/staff` SPA 200, unauthenticated `/v1/admin/staff` 401 with `no-store`, production bundle includes staff chunk and targets `https://ownashop-api.onrender.com/v1`.
- [x] Production staff bootstrap and login/UI smoke completed with owner approval: first production super_admin created via `admin:grant`; production API smoke 28/28 and Playwright UI smoke 1/1 passed; no business/tenant/member records changed.
- [x] Backup production super_admin account created via `admin:grant` and TOTP enrolled/verified (verified role, 2FA flag, staff list); credentials kept only in local temp files.
- [x] Owner follow-up completed 2026-12-29: production super-admin password rotated, TOTP activated in an owner-controlled authenticator app, and local production temp credential files deleted.

## Review
- Local verification: server `tsc` clean; new integration test standalone `tsc` clean; client lint (0 errors, 2 pre-existing warnings), 180/180 tests, and build pass. The integration suite skipped locally because `TEST_MONGO_URI` is unset (no local replica-set Mongo/Docker).
- PR #134: all checks green (server typecheck + full suite including `admin-staff.integration.test.ts`, client lint/build/tests, e2e smoke, GitGuardian); squash-merged into `staging` at `2117403`.
- Staging deploy verified: Render `ownashop-staging` live at `2117403`; Vercel staging preview READY at `2117403` (`https://ownashop-preview.vercel.app/admin/staff` 200, bundle includes staff chunk and calls only `https://ownashop-staging.onrender.com/v1`); `/health` 200; unauthenticated `/v1/admin/staff` 401 with `no-store`.
- Live staging staff-management smoke passed 22/22 checks as the staging super admin (list filters, safe DTO/no secrets, invalid query and anonymous rejections, self-action guards, no-op promote/restore, create validation, unknown-target 404); no credentials/TOTP/cookies printed and no staging state changed except audit rows/session.
- Docs PR for deployment record opened on `staging`; production untouched. Promotion to `main` awaits owner approval.
- Promotion: CodeQL flagged three new high alerts in staff code; fixed in PR #137 and verified green. Promotion PR #136 merged at `7f9f421`; `main` sync merge `6e6c0bf` on `staging`. Production and staging health/API/SPA/bundle probes passed, and staging live smoke re-passed 22/22 after the fix.
- Production staff bootstrap + smoke: owner approved creating the first production super_admin and enrolling TOTP. Production API smoke passed 28/28 checks and Playwright production UI smoke passed 1/1. Credentials/TOTP values were kept only in local temp files and never printed or committed; owner should rotate the password and register the TOTP secret in their authenticator app.

# Single Vercel project with staging branch — 2026-12-27

Replace the separate `ownashop-staging` Vercel project with one `ownashop`
project: production stays on `main`, staging deploys from a permanent `staging`
branch (API and client together).

- [x] Point Render `ownashop-staging` at the `staging` branch (production `ownashop-api` stays on `main`); staging `CLIENT_URL` updated to the public staging preview domain `https://ownashop-preview.vercel.app`.
- [x] Configure Vercel `ownashop`: production branch `main`; `staging` branch preview uses staging API (`VITE_API_URL` branch override); dedicated preview domain `https://ownashop-preview.vercel.app` linked to all deployments from `staging` and public (project `ssoProtection` disabled, documented tradeoff).
- [x] Retire separate Vercel `ownashop-staging` project — owner deleted it from the Vercel dashboard; MCP confirms only `ownashop` (`prj_rl8WgEnZcRdUbQCEDIMOur0vg0w7`) remains (old project id returns 404).
- [x] Update `.github/workflows/ci.yml` to run on pushes to `staging` as well as `main`.
- [x] Update `DEPLOY.md`, `CONTRIBUTING.md`, `README.md`, `tasks/devops.md`, `Progress.md`, and `.agents/memory/*`; verify staging/production health and admin probes; open PR #124 into `staging`.
- [x] Merge PR #124 into `staging` and promote via PR #125 to `main` (`e3e49fa`); verify post-deploy Render production/staging live commits, Vercel production READY, and health/SPA/bundle/admin probes on both environments.
- [x] Merge rollout/rule docs (#126, #128) and the CI harness race fix (#129) into `staging`.
- [x] Correct promotion workflow docs/memory: squash promotion PRs (because `main` enforces linear history) and merge `main` back into `staging` immediately after every promotion or hotfix.
- [x] Promote `staging` to `main` via PR #127 (squash merge, `31832c6`) and merge `main` back into `staging` (`b6de1c9`); CI green on both heads, Render production/staging live at their commits, and production/staging health/SPA/bundle/admin probes verified. Vercel skipped client builds with `CANCELED`/Ignored Build Step because no client files changed; aliases remain on the prior READY client deployments.
- [x] Owner assigned dedicated preview domain `https://ownashop-preview.vercel.app` to the `staging` branch (linked to all deployments from `staging`); verified SPA routes and staging API host in bundle, updated Render staging `CLIENT_URL` and docs.

## Review

- Staging preview domain `https://ownashop-preview.vercel.app` is public (200) and serves `/admin/login`, `/admin/forgot-password`, and `/admin/reset-password` with the SPA root; its bundle calls `https://ownashop-staging.onrender.com/v1` only.
- Production `https://ownashop.vercel.app` serves the same SPA routes; its bundle calls `https://ownashop-api.onrender.com/v1` only.
- Both APIs return 200 for `/health`, 401 with `Cache-Control: no-store` for unauthenticated `/v1/admin/overview`, 400 for `portal: "trader"`, and generic 200 for `portal: "admin"` / plain requests to an unused `.invalid` address (no emails sent, no production data or auth writes).
- Staging Render `ownashop-staging` tracks `staging` and is live at `609386c` (latest docs commit; `CLIENT_URL=https://ownashop-preview.vercel.app`, CORS verified); production `ownashop-api` is live at `31832c6` (`main`). CI passed on the promotion heads and PR #131. Vercel production aliases point to the READY `e3e49fa` client deployment and the staging preview domain to the READY `babf265` client deployment (no client changes in the promotion; Vercel Ignored Build Step canceled the new builds). Production bundle calls only `https://ownashop-api.onrender.com/v1`; staging bundle calls only `https://ownashop-staging.onrender.com/v1`. Both environments re-verified for `/health` 200, admin SPA routes 200, admin overview 401 `no-store`, and recovery 400/generic 200 probes.
- Owner deleted the retired `ownashop-staging` Vercel project; MCP lists only `ownashop` and the old project id returns 404. PR #121 (admin recovery deploy docs + e2e path fix) was retargeted to `staging` and merged before #124.

# Dependency security audit — 2026-12-27

Resolve the 3 moderate Dependabot/npm audit advisories on `main`.

- [x] Client: `npm audit fix` bumps `postcss-selector-parser` 7.1.7 → 7.2.1 in `client/package-lock.json` (removes `cssesc`); `client` audit 0 vulnerabilities.
- [x] Server: add `overrides.minimatch: ^11.0.28` in `server/package.json` (nodemon's nested `minimatch` 10.2.6 and glob's `minimatch` deduped to 11.0.28; `semver` 7.8.6); `server` audit 0 vulnerabilities.
- [x] Verification: `npm audit` clean in `client/` and `server/`; `nodemon --version` 3.1.14 works; server typecheck passes; client lint (0 errors, 2 known warnings), 158/158 tests, and build pass.

# Admin password recovery — 2026-12-27

Add staff-only password reset/recovery from `/admin/login` and inside the admin
portal without weakening trader auth rules or TOTP 2FA.

- [x] Server: `forgotPasswordSchema` optional `portal: "admin"`; service gates admin-portal requests to eligible staff (staff role + zero `member` rows) with generic response; `sendResetPassword` routes eligible staff to `/admin/reset-password` and everyone else to `/reset-password`.
- [x] Client: extract shared `PasswordResetForm` (used by trader and admin reset pages, clears cached session on success); add `/admin/forgot-password`, `/admin/reset-password`, login "Forgot password?" link, and sidebar/mobile reset action with confirmation modal; mirror `portal` in client schema.
- [x] Tests: server integration `admin-password-reset.integration.test.ts` (1/1 pass); client schema test additions (158/158 pass).
- [x] Verification: server typecheck clean; client lint (0 errors, 2 known warnings) and build pass; Playwright recovery smoke `e2e/admin-recovery.spec.ts` 4/4 pass against local dev server with stubbed API.
- [x] PR #120 CI green and squash-merged to `main` (`05464e7`, 2026-12-27).
- [x] Deployed: Render `ownashop-api` and `ownashop-staging` live at `05464e7`; Vercel production `ownashop` and staging READY at `05464e7`; prod/staging `/health` 200; invalid portal 400 vs generic 200 for unknown addresses; unauth admin overview 401 `no-store`; stubbed Playwright recovery tests 4/4 pass against production and staging URLs after teaching the spec to match deployed `/v1/*` API paths.

# Paystack renewal matching fix — 2026-12-24

Diagnosed a live monthly renewal that Paystack charged successfully but the
webhook silently ignored (`subscription.create` arrived while trialing and was
filtered out, so the subscription code was never stored).

- [x] Record `subscription.create` codes on any local status; only active-ish rows move period end.
- [x] Normalize plan id from `charge.success`; renewal lookup falls back to customer code + plan, ignores trader invoice charges, warns when unmatched.
- [x] Repair Ownatek via replay of verified Paystack event (`7b8f89cc…`): active until 2027-01-23, code `SUB_ir6w2i2b9fkvex0`, payment + notification once.
- [x] DEPLOY.md Paystack webhook event checklist; unit + integration regression tests (trial-time code storage, missing-code renewal + replay idempotency, charge.success plan matching, non-renewal invoice charge).
- [x] Verification: server typecheck clean; full serial suite 273/273 pass; test DBs cleaned.
- [x] PR #112 CI green (server, client, e2e, CodeQL, GitGuardian, Vercel) and squash-merged to `main` (`419c4b2`).

# AI cost guards, device draft, data-quality suggestions — 2026-12-23

- [x] `max_tokens: 800` on every chat completion; 24h tenant-scoped Redis extraction cache keyed by tenant + SHA-256 of normalized text; transcription and failed parses never cached.
- [x] Order-capture message kept on device per user for 30 days (`lib/order-capture-draft.ts`), cleared when applied or on sign-out; automatic offline parse queue still deferred.
- [x] Duplicate customer/product suggestions (data-quality check) and supplier-receipt/alias reuse shipped in phase 4 / PR #104.
- [x] Tests: provider test passes explicit empty transcription model so ambient env cannot leak; full suite 267/267 at that time; PR #104/#105/#107 merged.

# Repo licenses, security and contribution docs — 2026-12-23

- [x] Proprietary `LICENSE`; README security/license sections; package manifests point to license (`SEE LICENSE IN LICENSE`), server private.
- [x] `SECURITY.md` (private reporting `support@ownashop.com`, 3-business-day ack / 30-day fix target, safe harbour), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `.github/CODEOWNERS`.
- [x] GitHub settings confirmed by owner: description/topics, Dependabot alerts + updates, secret scanning + push protection, CodeQL default setup, private vulnerability reporting, `main` ruleset.
- [x] PR #108 merged (`6caad6a`).

# Application audit fixes — 2026-12-22

Goal: resolve every finding from the audit before the next test run.

## High
- [x] Account deletion: also delete suppliers and purchase orders; add both to the account export.

## Medium
- [x] Invoice create: run stock deduction inside the transaction (re-read products with the session).
- [x] Client IP: stop trusting `cf-connecting-ip` / `true-client-ip` unless the deployment is actually behind that edge.
- [x] Logs: redact bearer tokens carried in URL paths (`/pay/:token`, `/statement/:id/:token`, `/v1/invites/:token`).

## Low
- [x] Paystack invoice callback origin from `PUBLIC_API_URL`, not the Host header.
- [x] One set of process handlers; graceful shutdown closes the HTTP server.
- [x] Queued email gets a `tenantId` so tenant deletion removes customer-addressed mail too.
- [x] Global search: platform-aware ⌘/Ctrl hint, `aria-haspopup`, no stale rows under 2 characters.
- [x] Offline payments: never queue with an empty user id. Pick-list keys cleared on sign-out.
- [x] Docs/deps: update README scripts/CI, package name typo, move `shadcn` to devDependencies, drop `ts-node`/`@types/dotenv`.

## Verification
- [x] Server typecheck + focused tests; client lint/test/build.
- [x] Full server suite with `TEST_MONGO_URI`: 241/241 pass.

## Review
- `server/.env.example` already documented every optional variable (the first read was truncated); no change needed.
- The invoice create now re-reads products inside the transaction and passes the session to `applyStockMoves`; void already did the same.
- Client: 102/102 tests, lint 0 errors (2 known warnings), build passes.

# AI order capture (planned) — 2026-12-22

Spec, permission model and Vector schema: `tasks/ai-order-capture-plan.md`.
Turns pasted WhatsApp text (later: notebook photos, voice notes) into a
reviewed invoice draft; Upstash Vector only for fuzzy matching; nothing is
issued without the trader.

- [x] Phase 0: provider interface, pure parser + fixtures, Mongo-only matching, thresholds. (auto 63%, recall 100%, 0 false positives - see the plan's Phase 0 results)
- [x] Phase 1: Vector index + tenant namespaces, resolution chain, `/v1/ai/order-draft`, client sheet, owner toggle. (sheet text now survives close/reload; the automatic offline-parse queue is still deferred)
- [x] Phase 2: photo capture. (client downscales to 1280px, server caps at ~2 MB, image not stored)
- [x] Phase 3: voice capture. (MediaRecorder in the sheet, transcription in the provider, transcript shown for review; alias learning stays Phase 4)
- [x] Phase 4: alias learning, supplier-receipt reuse, data-quality suggestions.

# Global search palette (entities + pages) — 2026-12-22

Goal: one search box in the navbar (⌘K / Ctrl K on desktop, icon on mobile)
that finds customers by name/phone, products by name, invoices by number, and
jumps to any page. Reuses the existing scoped list endpoints, so location
access rules apply automatically.

- [x] `lib/global-search.ts`: pure helpers (nav pages from `sideBarLinks` with
      the staff reports rule, page filtering, grouped results, keyboard-order
      flattening).
- [x] `components/ui/global-search.tsx`: dialog palette, debounced queries
      (min 2 chars, previous results kept while loading), ⌘K shortcut,
      arrow/enter keyboard nav, grouped rows with icons, loading/empty/error
      states, mobile icon trigger.
- [x] Mount it in `components/ui/navbar.tsx`.
- [x] Unit tests for the helpers; client lint, test, build.


## Review
- Verified in the running app: Ctrl+K opens, arrows move the highlight, Enter and click open the result, Esc closes, empty state reads well, mobile icon opens the same palette.
- Results are kept on screen while the next search loads (`keepPreviousData`), important on slow connections.
- Client: lint 0 errors, build passes, 102/102 tests (11 new).

# Email template facelift (Ink & Lime) — 2026-12-22

Goal: transactional email matches the app's Ink & Lime theme instead of the
stock blue Arial layout, with every email surface covered.

- [x] `email-templates.ts`: new `baseLayout` (ink letterhead + lime edge, white
      sheet on off-white canvas, type stacks, ink pill action, lime code slip,
      ledger money block, warm bank-transfer box, mobile media query, preheader).
- [x] Refactor `baseLayout` to an options object; per-template content styling;
      drop the account-security note on customer-facing mail.
- [x] Cover the remaining email sources: `oneTimeCodeTemplate` for Better Auth
      OTP mail, `lowStockAlertTemplate` for the owner low-stock cron.
- [x] `low-stock-alert.ts`: share `lowStockAlertLines` between the plain body
      and the branded template.
- [x] Update `email-templates.test.ts` to the new letterhead and Ink & Lime.
- [x] Render every template and check at 390px and 1280px (screenshots).
- [x] Docs: `DESIGN.md` email section, `Guide.md` email module.

## Review
- Desktop and mobile previews of all 15 emails looked right: ledger rows align,
  lime stays an accent, warm bank box reads clearly, chips wrap, and the
  deadline callout carries the chargeback urgency. Fixed from the visual pass:
  flush chargeback paragraphs, an ineffective mobile full-width button rule,
  and two straight apostrophes.
- `npx tsc --noEmit -p src/tsconfig.json` clean; full server suite run below.

# Store-scoped team access (v1) — 2026-12-22

Goal: owner can invite a manager/staff and assign one or more locations; scoped
members only read/write data for their assigned locations, enforced server-side.
Approved product defaults: multi-location per person; shared customers & product
catalogue (balances/stock scoped); scoped managers invite/manage staff in their
locations, owner only invites managers and changes assignments; staff limited to
stock actions, no cost or price edits. One PR — access control cannot ship
partially.

## Phase 1 — Scope foundation
- [x] `member.model.ts`: add `storeIds?: ObjectId[]` (undefined = legacy/all).
- [x] `invitation.model.ts`: add `storeIds: ObjectId[]` (default `[]`).
- [x] `middlewares/auth.middleware.ts`: `requireTenant` resolves `req.tenant.storeIds`
      (`null` = unrestricted/owner; explicit array = allowed; legacy non-owner
      without field falls back to all active tenant stores).
- [x] `libs/store-scope.ts`: `StoreScope`, `scopeFilter(scope, field)`,
      `isStoreInScope`, `validateStoreSelection(tenantId, storeIds)` (exist,
      tenant-owned, active), 403 helper.
- [x] `libs/cache.ts`: `requestScope` includes sorted store scope (`all` or ids).
- [x] `scripts/backfill-member-store-scope.ts` + `migrate:member-store-scope`
      npm script: backfill active non-owner members and pending invites to all
      active stores.
- [x] `account.service.ts`: confirm export includes new fields (test only).

## Phase 2 — Invites, members, team
- [x] `validations.ts`: `createTenantInviteSchema` requires `storeIds` (1..100);
      `updateTenantMemberSchema` accepts optional `role` and/or `storeIds`
      (at least one, min 1 when present).
- [x] `invite.service.ts`: validate stores; manager can invite staff only into
      stores inside own scope; resend updates storeIds; list/get return
      `storeIds` + `storeNames` (scoped manager sees only invites inside scope,
      revoke same rule); accept/`upsertMember` copies invite storeIds onto the
      member (also on reactivation); audit metadata includes storeIds.
- [x] `email.service.ts` + `libs/email-templates.ts`: invite email lists the
      location(s).
- [x] `tenant.service.ts`: member list returns `storeIds` + `storeNames`
      (scoped manager sees owner + members sharing their stores); update member
      role/storeIds owner-only; manager removal restricted to staff whose
      stores are inside manager scope.
- [x] `controllers/tenant.controller.ts`, `routes/tenant.routes.ts`: pass scope,
      handle new input.
- [x] Invite acceptance page shows location names.

## Phase 3 — Server enforcement (every surface)
- [x] Stores: list scoped; `create`/`archive`/`restore`/`delete`/`set-default`
      owner-only; update within scope; block archive/delete while active
      members or pending invites reference the store; stock adjust/stocktake/
      activity/performance require store in scope.
- [x] Products: stock views (`stockByLocation`, totals, status, variants, sales,
      list summary) filtered to scope; `storeId` query outside scope -> 403;
      create/update/archive/restore owner/manager only (staff loses catalogue
      writes); scoped manager stock edits preserve out-of-scope stock entries;
      cost still hidden from staff.
- [x] Invoices: list/detail/create/void/rotate-token/payments/pick-list scoped
      by invoice `storeId`; explicit foreign `storeId` -> 403, foreign resource
      -> 404.
- [x] Payments: list, range summary (dashboard), detail, receipt, refunds
      scoped through the invoice's `storeId` (aggregation lookup where needed).
- [x] Customers: shared directory; list balances/owing filter and detail
      invoices/balances/aging scoped to stores; delete + statement-link rotation
      restricted to owner or unrestricted manager.
- [x] Stock transfers: visible when either end in scope; create requires both
      ends in scope; dispatch/cancel require source in scope; receive requires
      destination in scope; suggestions scoped.
- [x] Purchase orders: list/detail/suggestions/restock/create/update/order/
      receive/return/cancel scoped by `storeId`.
- [x] Suppliers: shared directory; order history/totals scoped to POs in scope.
- [x] Reports: profit report + CSV exports filter invoices/payments to scope.
- [x] Notifications: add optional `storeId`; pass at location call sites
      (invoice paid, transfers, chargebacks, low stock derived counts); scoped
      inbox/derived/SSE only show rows whose `storeId` is in scope; read/dismiss
      gated by visibility.
- [x] Audit: add optional `storeId` to model + `recordAudit`; pass at
      store-scoped call sites; scoped manager sees only rows with storeId in
      scope (tenant-wide rows owner-only).
- [x] Upload: restrict product image upload/delete to owner/manager (matches
      product edit rights).

## Phase 4 — Client
- [x] `types.d.ts`: member/invite `storeIds` + `storeNames`; invite details
      `storeNames`; request types.
- [x] `routes/team/index.tsx`: invite form location multi-select (required;
      manager picker limited by scoped `/v1/stores`); member rows show
      locations; owner edits member locations; hide role/assignment controls
      for managers.
- [x] `routes/invite/accept/index.tsx`: show assigned locations.
- [x] Locations page: create/archive/delete/default owner-only UI; manager edits
      only assigned stores; staff read-only.
- [x] Product form/actions: staff cannot create/edit/archive products.
- [x] Customers page: hide delete/statement actions for scoped managers.
- [x] Location filters/pickers use scoped stores; graceful empty state.
- [x] Offline catalogue key includes scope so removed locations don't linger.
- [x] Surface 403 location errors via toast; client `npm run lint`/`build`.

## Tests
- [x] Server integration (`http-harness.ts`): invite storeIds validation and
      manager scope limits; accept/reactivate copies stores; resend updates
      stores; member list/update/remove rules; legacy fallback + backfill.
- [x] Server integration: scoped staff vs manager vs owner on stores, products
      (stock merge + cost), invoices, payments/summary, customers/aging, stock
      adjustments, transfers, purchase orders, suppliers, reports/exports,
      notifications, audit; foreign store 403/404; cache key isolation between
      scopes.
- [x] Update existing tests/fixtures creating invites/members.
- [x] Client tests: validation/types updates; team invite location requirement
      and member assignment rendering.
- [x] Docs/memory: `Guide.md` team + locations, `.agents/memory/decisions.md`,
      `tasks/todo.md`.

## Verification
- [x] Server: `npx tsc --noEmit -p src/tsconfig.json` and full `npm test` (239/239).
- [x] Client: `npm test`, `npm run lint`, `npm run build`.
- [x] Branch + PR #94 + CI green; squash-merged to main (reviewer subagent unavailable, self-review pass done).

# Offline capture polish + e2e (2026-12-21)

Scope: close the offline UX gaps found in review (stuck failed payments, instant discard) and add
Playwright coverage for offline invoice capture including a stock-conflict resolve flow.

- [x] Local-only queries (`offline-catalogue`, `offline-outbox`) set TanStack Query
      `networkMode: "always"` so cached catalogue and saved invoices load while offline; queueing
      an invoice invalidates the outbox and outbox reads are always fresh on mount.
- [x] Invoice detail saved-payment list shows amount, method, saved time, server `lastError`,
      and Try again (requests offline sync) + Discard with a confirmation modal; 4xx payment
      failures are marked failed, while network/401/408/429/5xx stop the run and stay pending.
      Successful replays also invalidate customer queries.
- [x] Pending saved invoices require confirmation before discard (`Keep invoice` returns to the
      edit dialog); the save-offline flow marks outbox stale and new invoice shows the offline
      banner regardless of cached-catalogue state.
- [x] `seed-e2e.ts` tops product stock back up to 50 so repeat smoke runs and the stock-conflict
      conflict scenario have stock; Playwright smoke adds offline invoice save/sync, stock
      conflict resolve with adjusted quantity and retry, and discard confirmation specs.
- [x] Docs/memory: `Guide.md`, Help FAQ, `tasks/beta-readiness.md`, decisions/lessons.
- [x] Verification: client `npm test` (89/89, 19 files), `npm run lint` (0 errors, 2 pre-existing
      warnings), `npm run build`; server `npx tsc --noEmit -p src/tsconfig.json`; Playwright smoke
      against local API + seeded data (10/10 pass, ~2.4m) after restarting stale dev servers.
- [ ] PR, CI green, squash merge.

# Test coverage completion (2026-12-16)

## Goal
Finish the coverage audit: raise automated coverage across server and client so
every money path, route family, and shared lib has a test, without changing
product behavior (except bugs the tests exposed).

## Changes
- Server HTTP harness `src/tests/http-harness.ts`: real Express app on an ephemeral
  port, `request`/`withServer` helpers, real Better Auth `createTestActor`,
  `moveActorToTenant` (also updates the Better Auth session's activeOrganizationId).
- `src/tests/http-core.integration.test.ts` and `http-flows.integration.test.ts`:
  every route family end to end (health, auth/sessions/2FA, cron gates, webhooks,
  404s; tenant/team/invites, stores, products, customers, invoices, payments,
  reports, subscriptions).
- `src/tests/service-coverage.integration.test.ts`: sales velocity + run-out,
  product/location performance, profit report + CSV export, notification feed
  (dedupe/audience/read/dismiss/preferences), state-derived notifications,
  location activity, stock adjustments + stocktake (incl. variants), invitations
  (roles, resend, list, revoke, lookup, accept branches), payment list/summary/
  detail/receipt (incl. orphan payment fallbacks).
- `src/libs/misc-libs.test.ts`: billing periods, notification types, slugs,
  Paystack webhook signature, subscription access gate, OTP/token helpers,
  tryCatchFn, response helpers, auth cookie forwarding, compression/helmet options.
- Client: 13 new Vitest files under `src/lib/` plus
  `src/features/products/variants.test.ts` (utils, status, offline payments,
  run-out, notifications, legal, marketing, validations, constants, theme, api,
  analytics, variants).
- Bug fixes found while writing the tests:
  - `updateCustomerSchema` reset `priceProfile` to `retail` on any PATCH that
    omitted it; it is now an optional field.
  - `acceptTenantInviteService` compared a Mongoose ObjectId with a string, so
    "already a member" was never detected; both sides are now stringified.

## Verification
- Server typecheck: `npx tsc --noEmit -p src/tsconfig.json` — clean.
- Server full suite: `TEST_MONGO_URI=... npm test -- --test-concurrency=1` — 188/188
  pass in ~4 minutes (CI timeout is 15).
- Server coverage (`npx c8 --all npm test`): statements/lines 82.89%,
  functions 77.22%, branches 69.64% (baseline 38.68% / 39.13% / 70.05%).
- Client: `npm test` 63/63 pass across 15 files, `npm run lint` 0 errors,
  `npm run build` passes.
- PR/CI/merge pending.

# Low-stock email location names and Ownashop email branding (2026-12-16)

## Goal
Make low-stock alert emails identify affected locations by readable name/address
instead of a store ObjectId, and remove the remaining OjaHub wordmark from email
templates (rename to Ownashop).

## Changes
- `server/src/libs/low-stock-alert.ts`: `storeLocationName` formats `store.location`
  and `address` (fallbacks: one of them, then "Unknown location");
  `lowStockAlertHtml` escapes product/location text and renders readable alert lines.
- `server/src/jobs/lowstockcron.ts`: loads `address` + `store.location` for stores and
  passes resolved location names to the alert body.
- `server/src/libs/email-templates.ts`: shared `baseLayout` header now reads Ownashop
  instead of the split Oja/Hub wordmark.
- Tests: `src/libs/low-stock-alert.test.ts`, `src/libs/email-templates.test.ts`, added
  to `server/package.json` test script.

## Verification
- `cd server && npx tsc --noEmit -p src/tsconfig.json` — clean.
- `npx tsx --test --test-force-exit src/libs/low-stock-alert.test.ts src/libs/email-templates.test.ts` — 3/3 pass.
- PR/CI/merge pending.

# Money transactions + multi-instance verification + test coverage (2026-12-16)

## Goal
Close the two architecture gaps from the backend review: atomic multi-document
money writes (transactions) and proof that SSE fan-out is multi-instance safe,
then raise coverage on the money paths.

## Findings before building
- `notification-stream.ts` already fans out through a MongoDB change stream on
  `notifications`, so every API instance receives inserts (multi-instance safe).
  Only `revokeTenantStreams` is instance-local and has no callers (dead export).
- No app code used `withTransaction`/`startSession`. Local dev may run a
  standalone mongod, so the helper must fall back when Mongo has no replica set.
- Money flows that write more than one document:
  1. Record manual/offline invoice payment: payment + invoice(s) + customer credit.
  2. Paystack invoice webhook: payment claim/status + invoice(s) + customer credit.
  3. Refund: payment `refundedKobo` claim + reopen invoices/credit.
  4. Lost chargeback: payment dispute/status + reopen invoices/credit + tenant counters/suspension.
  5. Subscription activation: payment + subscription upsert + user onboarded flag.

## Plan
- [x] Add `server/src/libs/transaction.ts`: `runInTransaction` + capability detection, standalone fallback, session options helper.
- [x] `applyPaymentAllocation` accepts a session, re-reads invoices inside the transaction, returns reminder workflows to cancel after commit.
- [x] Wrap record-payment and Paystack invoice-payment flows in transactions; keep email/notification/audit/workflow side effects after commit.
- [x] Wrap refund, lost-chargeback, and subscription activation DB writes in transactions; side effects after commit.
- [x] `reversePaymentAcrossInvoices` accepts a session and already-reversed offset for partial refunds; cache bump moved to callers after commit.
- [x] SSE: remove dead `revokeTenantStreams`, document change-stream fan-out; add integration test proving a write from another connection reaches a subscriber.
- [x] Add integration tests: transaction rollback/commit, payment recording + idempotency replay + surplus, webhook idempotency (concurrent), refunds, chargebacks (duplicate loss, suspension), subscription activation/renewal, notification stream.
- [x] Update `server/package.json` test script; run typecheck + all tests against replica-set Mongo; clean test DBs.
- [ ] PR, CI green, squash merge. Update memory/decisions and runbook if behavior/ops changed.

## Verification
- `cd server && npx tsc --noEmit -p src/tsconfig.json` — passes.
- `TEST_MONGO_URI=<Atlas dev URI> npm test` — 152/152 pass, including 10 new
  integration tests (transaction atomicity/retry, invoice payment recording and
  webhook idempotency, refunds, chargebacks, subscription activation, notification
  change stream). Email sending short-circuits in `NODE_ENV=test` so tests never
  call Brevo.
- Manual partial-refund audit uncovered and fixed an allocation-order bug:
  repeated partial refunds now pass `alreadyReversedKobo` so each refund continues
  through the payment's allocations instead of reopening the same invoice twice.
- Renewal notifications fixed (2026-12-16): subscription renewal activation now
  creates the `subscription_payment` owner notification like first activation.
  The payment row is still created already `succeeded`, but the outcome
  distinguishes "created by this renewal event" from "already succeeded on
  replay", so concurrent/replayed renewal webhooks notify exactly once (deduped
  by payment reference) while renewal analytics still does not emit
  `subscription_started`. Covered by the subscription activation integration
  test; full suite 152/152 pass.
- PR/CI/merge pending.

---

﻿# Subscription-inactive state (plan ended)

## Goal
When a write is blocked with "Your subscription is no longer active. Renew it to make changes.",
show a dedicated full-page state matching the Figma design (node 626:5408, Oja Project 2026)
instead of only a toast, and make that state reachable directly.

## Status: implemented

## What shipped
- `client/src/lib/api.ts` - `ApiError` keeps the HTTP status; a 403 with the subscription
  message dispatches `ownashop:subscription-inactive`.
- `client/src/routes/root/layout.tsx` - listens for that event and navigates to
  `/subscription-inactive` (no-op when already there).
- `client/src/routes/subscription-inactive/index.tsx` - the page:
  - top warm card with lock badge, "Your plan has ended", real plan end date,
    "View my records" and "Renew from <lowest plan price>";
  - "You can still" (checks) and "Paused until renew" (locks) panels;
  - illustration and decorative vectors from `client/public/subscription/`.
- `client/src/routes/index.tsx` - route registered top-level with `requireAuth` + SEO handle.
- `client/src/middlewares/auth.ts` - `/subscription-inactive` is reachable before onboarding
  completes, so a blocked user is not bounced back to the stepper.
- CTA destinations depend on onboarding state: records -> `/dashboard` or `/onboarding`;
  renew -> `/dashboard/settings/billing` or `/onboarding?step=4`.

## Verification
- `npm run lint` - pass.
- `npm run build` (`tsc -b && vite build`) - pass; the new route chunk builds.
- Manual check: verified on 2026-12-14 against staging - a blocked store write navigated to
  `/subscription-inactive` and the page rendered with the real plan-end state.

## Notes
- The billing banner idea was dropped: the new page's Renew button already leads to billing,
  so a link back from billing would be circular.
- Server-side gating is unchanged; reads remain available to expired tenants.

# Onboarding-resume smoke-test fixes

## Goal
Make `tasks/smoke-test.md` section 2 pass by inspection: persist partially typed step 1/2
input, and stop cleared progress from being re-saved by the layout's in-memory snapshot.

## Status: implemented

## What shipped
- `client/src/routes/onboarding/step1.tsx`, `step2.tsx` - each form subscribes to
  react-hook-form `watch()` and reports changes through a new `onDraftChange` prop.
- `client/src/routes/onboarding/layout.tsx` - stable callbacks merge step 1 data and nested
  step 2 store data into the draft, so the existing progress effect saves every keystroke.
  `resetOnboarding` clears storage, nulls the saved snapshot, and blocks further writes; it
  is shared with the success page through outlet context and used by `finishOnboarding`.
- `client/src/lib/onboarding-progress.ts` - `OnboardingStoreDraft` is partial, since a draft
  may hold only some store fields.
- `client/src/routes/onboarding/success.tsx` - confirmed payment/trial calls
  `resetOnboarding()` instead of clearing storage directly.

## Verification
- `npm run lint` - pass; two `react-hooks/incompatible-library` warnings on RHF `watch()`
  (React Compiler skips memoizing those components; no errors).
- `npm run build` (`tsc -b && vite build`) - pass.
- Static trace of section 2: checks 2-5 pass; check 1 now passes because every form change
  is written to localStorage before a reload.

## Review
- Independent reviewer: PASS (no Critical/Required). Three nits applied: the resume redirect is
  no longer overwritten by the write effect, the legacy sessionStorage read is guarded, and the
  parsed draft shape is checked.
- Follow-ups implemented: saved drafts expire after 30 days, and progress is stamped with the
  owner's user id so a shared browser cannot resume another account's draft (the layout reads
  the session from the requireAuth cache).
- Second reviewer pass: CHANGES - expiry ran after the owner check, so an expired foreign draft
  was never purged. Fixed by checking expiry first; also dropped the unowned legacy store ID on
  owner mismatch and skipped writes while the owner id is unknown. Lint and build re-run clean.

## Staging smoke test (section 2), 2026-12-14
- Live against https://ownashop-staging.onrender.com via the local client proxy, smoke account.
- 1 partial step-1 fill + reload: PASS (values and step restored).
- 2 step 2 -> Finish later -> /onboarding: PASS (redirects to ?step=2 with values).
- 3 store creation -> step 4: PASS after deploying 72d447d. Store created, plans loaded with
  real prices, and a deleted store ID was restored from /stores on reload.
- 4 onboarding logout -> login: PASS (same step and values resume).
- 5 confirmed success page (trial) clears progress: PASS. Dashboard sign-out clears a planted
  record and legacy key: PASS. Registration clears a planted record: PASS (throwaway
  `smoke-register-1797231981@example.com`, unverified, auto-deletes after 30 days).
- Section 4 (Paystack, test mode): payment via test checkout returned to the CLIENT_URL callback
  (ownashop.vercel.app) and verified on demand through the checkout status endpoint. Success page
  showed the confirmed summary only once `succeeded`; subscription became `active` with
  `currentPeriodEnd` 2027-01-14 and the trial dates kept as history; payment record `succeeded`.
  An abandoned checkout did not cancel the trial. A declined payment was not runnable once the
  plan was active (the server refuses a second checkout), and the duplicate-webhook check needs
  the Paystack secret to sign a payload, which Render never exposes.
- The trial was started to reach the success page, so this account is now onboarded
  (`isOnboarded: true`) and can no longer be used for resume tests. Store
  `6b1fe8dbac8ef94f214bef1f` was created on staging, and the smoke account now holds a test-mode
  active monthly subscription.
- Note: item 3 first failed because the gate fix was only in the working tree; staging runs
  `main`. Commit 72d447d deployed it (Render auto-deploy).
- Re-ran checks 1-4 on a fresh verified account (`cobimbachu@outlook.com`, created this session):
  all PASS (partial values, Finish later resume, store creation + step 4 reload, logout/login
  resume). No trial was started, so that account is still un-onboarded at step 4 and reusable.
- Also verified: unauthenticated upload POST/DELETE and both cron endpoints return 401;
  a second trial request on the active account returns 409.
- 3.3 expired state: backdated the new account's `trialEndsAt` in `ownashop_staging`;
  `/subscriptions/current` returned `expired`, the dashboard showed the ended-plan indicators
  (sidebar "Trial ended", settings "1 pending"), and writes stay blocked by the current gate
  design (the smoke doc predates it). Status and dates were restored to `trialing` afterwards.
- 4.4 declined payment on the trialing account: checkout status became `failed`, the payment
  record was marked failed, and the trial was not cancelled.
- Section 1 (teams), new-account invite path on the new account with
  `charlesmutob@gmail.com`: accepted as staff; staff created a product (201) but got 403 for
  invites, the member list, and role changes; the owner changed the role staff -> manager and
  then removed the member. Existing-account accept path not exercised through the real link.
- Removal used to delete the member's sessions, so the open tab got a 401 error page instead of
  the doc's 403 + `/access-removed`. Fixed in 8942873 (deployed): the session is kept and the
  member status gates access. Re-verified live - `/v1/tenant` returns 403 and reloading the
  member's open tab lands on `/access-removed`.
- 5.4 password reset: the emailed link opened `/reset-password`, a new password was set, and the
  app redirected to `/auth/login`. The reset revokes existing sessions, as expected.
- 5.1/5.2 cron: both endpoints return 200 with the real `x-cron-secret` (401 without it).
- Webhook security: unsigned requests get 400 and a forged signature gets 401.
- 4.5 duplicate signed `charge.success`: accepted (200) and idempotent - one payment record
  stayed `succeeded` with the same period end, and the subscription's `currentPeriodEnd` did
  not move. Run by the owner with the real Paystack secret.
- A second invitation to `imonieroheguono@gmail.com` was accepted as staff (new-account path).
  After removing the member and re-inviting, the existing-account path was accepted as well:
  the page showed "You're signed in as ..." and joined without creating a new account. Every
  smoke-test section is now covered.

# Whole-site legal / privacy / accessibility / marketing audit

## Plan
- [x] Inventory public pages, forms, policy pages, tracking, payments, marketing copy.
- [x] Gate analytics behind consent; add Accept / Reject / Manage preferences and withdrawal
      (`lib/consent.ts`, `ui/cookie-consent.tsx`, `lib/analytics.ts`, root layout).
- [x] Publish a Cookie Policy grounded in the real storage inventory (`/cookies`); link it from privacy.
- [x] Draft Terms and Refund/Cancellation text for owner + legal review (`tasks/legal-drafts.md`).
- [x] Accessibility fixes: form error association, select label wiring, password-toggle focus.
- [x] Replace the public home placeholder with honest content; remove the unlinked Terms claim.
- [x] Measure token contrast; fixed `softGray` (4.22:1 -> 5.07:1), brand green reported.
- [x] Keyboard-only pass: login tab order, focus indicators, dialog focus trap, Escape, focus return.
- [x] Lint + build pass; browser-verified consent save/reopen/withdraw.

## Result
- Report delivered in the audit session. Key remaining risks: no Terms of Use page, no refund
  policy, brand green and `ink-500` contrast, analytics consent applies to PostHog only
  (Sentry stays on as reliability monitoring), and marketing claims on the auth screens need
  substantiation. Legal review required before publishing Terms or a refund policy.
- Reviewer round on the audit changes: BLOCK - PostHog received `$current_url`, including
  reset/invite tokens and verification emails. Fixed: URL properties are stripped to
  origin+pathname before sending (PostHog `before_send` and Sentry `request.url`), explicit
  opt-in after init so re-accept works after a reload, banner focus moves on reopen, invoice
  payment amounts removed from analytics, and the Cookie Policy wording corrected to mention
  the internal user id.
- Verification after the fixes: lint and build pass; 7 consent-logic checks pass (fresh,
  corrupt, non-boolean, round-trip, event, blocked storage); browser check confirms focus lands
  on the banner when reopened.

# Trader settlement via Paystack subaccounts (A + C)

## Status: implemented on the server, uncommitted

## What shipped
- `tenant.model.ts` - `paystackSubaccountCode`.
- `paystack.provider.ts` - `ensureSubaccount` (create/update) and `subaccount` +
  `bearer: "subaccount"` on invoice checkout.
- `tenant.service.ts` - saving a payout account creates/refreshes the subaccount
  (0% platform charge); a failure keeps the bank account but disables online payments.
- `invoice-payment.service.ts` - checkout requires a subaccount and the public page
  reports whether online payment is enabled.
- `invoice-page.ts` - `invoicePayAction` decides online / transfer / closed; direct
  transfers no longer claim automatic confirmation.
- `invoice-page.test.ts` - unit test, added to the server test script (98 pass).

## Still open
- Backfill subaccounts for existing payout accounts (re-save or a script).
- Legal review of the marketplace framing (brief drafted in `tasks/legal-drafts.md`).
- Trader-initiated refund recording (a refund action in the dashboard).

# Chargeback and dispute handling (done - 2026-12-15)

## What shipped
- Paystack `charge.dispute.create` / `.remind` / `.resolve` are normalised by the
  provider and handled by `server/src/services/chargeback.service.ts`.
- A dispute is recorded on its payment (`dispute` subdocument) with the raw provider
  status and an outcome of `pending | won | lost`.
- Loss is decided from `transaction.status === "reversed"`; `resolution` is only a
  fallback (`merchant-accepted`, `auto-accepted`). "declined" alone is not a loss.
- A lost dispute sets the payment to `reversed` and reopens the invoices it paid, using
  allocations recorded when the payment was applied. It writes a `dispute` event on each
  affected invoice and takes back any part that had become customer credit.
- The trader is notified in-app and by email when a dispute opens (with the bank
  deadline) and when it is decided.
- 2 lost chargebacks in a rolling 90 days pauses the trader's online payments
  (`paymentsSuspendedAt`). The public bill falls back to bank transfer, so customers can
  still pay.
- The dashboard shows the dispute state on the payment detail page and `reversed` in the
  payments list.

## Verified
- `npx tsc --noEmit -p src/tsconfig.json` clean; `npm test` 111 pass (9 new chargeback
  rules, 3 new dispute payload tests); client `lint` 0 errors and `build` succeeds.

## Still open
- A live dispute has not been replayed against staging; Paystack test mode disputes must be
  raised from the dashboard to exercise the full loop.
- Trader-facing copy explaining the pause is in the email only; a banner on
  Settings -> Payment methods is not built yet.
- Receipt branding ("<Trader> via Ownashop") is still open.

# Refund recording (done - 2026-12-15)

## What shipped
- `POST /v1/payments/:paymentId/refunds` records a refund the trader already made
  (`bank-transfer`, `cash`, or `paystack`), with an optional note.
- Owner/manager only. Not behind `requireActiveSubscription`, because correcting the
  ledger must stay possible even if the trader's own subscription lapsed.
- The amount is claimed atomically (`$expr` guard against `amountKobo`), so two tabs or
  a double tap can never refund more than the payment collected.
- Payments gained `refundedKobo` + `refunds[]` (audit trail). Payment revenue aggregates
  now subtract `refundedKobo`, so totals report money actually kept.
- The invoices the payment paid are reopened via `reversePaymentAcrossInvoices` - the
  same function chargebacks use - with a `refund` event on each affected invoice.
- Dashboard: refund form and refund history on the payment detail page, refunded amount
  under the amount in the payments list.

## Verified
- `npx tsc --noEmit -p src/tsconfig.json` clean; `npm test` 115 pass (4 new refund rules);
  client `lint` 0 errors, `build` succeeds.

## Deliberate limits
- A fully refunded payment keeps `status: "succeeded"` with `refundableKobo: 0` rather than a
  new `refunded` status, so no existing filter or metric had to change.
- Ownashop does not call Paystack to move refund money: the trader's settlement is theirs.

## Live test on staging (2026-12-15)
- Payout account saved for TheLuz -> Paystack subaccount `ACCT_0hsibxbbuv7si02`
  (production tenant Ownatek -> `ACCT_ay1yd0d2w5hglno`).
- INV-0001 (₦1,000) paid through the public bill with the Paystack test checkout.
  After the owner pointed the Paystack webhook at staging, the webhook confirmed
  it: the invoice became `paid` (balance 0) and the payment record `succeeded`.
- Incidental bug found and fixed (66e0827): a product saved without variant axes
  stored no `options`, so the next product save (invoice stock decrement) failed
  with `variants.0.options is required`. The variant schema now keeps the empty
  object and no longer requires it; regression test added (99 pass).

# Terms of Use page (open - needs owner/legal input)

## Goal
Publish a real `/terms` page and link it from the register form, the privacy and cookie
pages, and anywhere else that references terms.

## Why it is not done
The page needs decisions only the owner and a lawyer can make: legal entity, governing law,
refund stance, and liability. I will not publish invented terms. The grounded outline,
based on what the product actually does, is in `tasks/legal-drafts.md`.

## Checklist
- [ ] Fill every `[OWNER]`/`[LEGAL]` marker in `tasks/legal-drafts.md`.
- [ ] Create `client/src/routes/terms.tsx` and register `/terms` with SEO metadata.
- [ ] Link Terms from the register page (currently only the Privacy Policy is referenced),
      privacy, and cookie pages.
- [ ] Re-run lint/build and publish.

# Receipt branding, paused-payments banner, legal brief (done - 2026-12-15)

## Receipt and bill now name the seller
- The receipt PDF footer reads "<business> · Billed via Ownashop" instead of only
  "Powered by Ownashop", so the customer can see who they paid.
- The public bill footer reads "Billed by <business> · Powered by Ownashop".
  Covered by a test (`invoice-page.test.ts`) because this is now a legal
  position, not decoration.
- A receipt for a refunded payment no longer claims the full amount: it adds
  "Refunded" and "Net received" rows. Fully refunded receipts render too
  (`receipt-pdf.test.ts`, 3 cases).

## Paused payments is visible in the dashboard
- `GET /v1/tenant/summary` now returns `paymentsSuspended`,
  `paymentsSuspendedAt`, `paymentsSuspendedReason`, and `lostChargebackCount`.
- Settings -> Payment methods shows a banner when online payments are paused,
  stating the reason, that bank transfer still works, that no records were
  changed, and the support address to have it reviewed. Visible to every role,
  not just the owner, so a staff member is not confused when a customer cannot
  pay online.

## Legal brief
- `tasks/legal-brief.md` is the review brief: the marketplace question, the
  money-flow facts with file references, the refund/chargeback position, the
  suspension policy, data protection (NDPA + GDPR/ePrivacy), and two numbered
  question lists (one for the owner, one to send to counsel as-is).
- `tasks/legal-drafts.md` links to it and keeps the page copy.
- `PRIVACY.md` and `/privacy` now describe the trader's customer records, which
  were stored but not disclosed. The controller/processor split and the DPA are
  still open (flagged in the brief).

## Verified
- `npx tsc --noEmit -p src/tsconfig.json` clean; `npm test` 119 pass (4 new
  receipt/bill tests); client `lint` 0 errors, `build` succeeds.

## Still open
- A live dispute and a live refund have not been run against staging.
- `/terms` needs the answers in `tasks/legal-brief.md` section 8.
- Data processing agreement and sub-processor list are not written.

# Legal answers recorded and Terms drafted (2026-12-15)

## Owner answers
Recorded in `tasks/legal-brief.md` §8. Entity is not registered yet (trading name
Ownashop only); address 1 Awoyokun Street, Onipanu, Lagos; trading name on the
bill confirmed; trader-customer complaints are acknowledged and forwarded, not
adjudicated; refunds discretionary pending a choice; governing law requested as a
recommendation.

## Research that changed the documents
- **NDPC registration:** the "more than 200 data subjects in six months" test in
  the NDPC registration guidance means Ownashop is likely already a controller of
  major importance. Not started; owner task.
- **Tobacco:** National Tobacco Control Act 2015 s.13(4) bans selling tobacco
  "through mail, internet or other online devices". It is a prohibited category,
  not a restricted one, and vapes fall under it.
- **Narcotics:** NDLEA Act Cap N30 s.11 names cocaine, LSD, heroin, cannabis and
  "similar drugs" - so the Terms reference the statute instead of guessing at a
  list.
- **NDPA s.34** requires a response without unreasonable delay and sets no fixed
  number of days; 30 days is the working practice and is what we publish.
- **Governing law:** Nigerian law + exclusive Lagos State courts recommended,
  with a 30-day negotiation step; arbitration under AMA 2023 noted as the
  alternative if privacy of disputes matters more than cost.

## Written
- `tasks/legal-drafts.md` now holds a **full Terms draft (16 clauses)** built from
  the owner answers and checked against the code: auto-renew is real
  (`disableSubscription`), cancel keeps access to period end, past-due blocks
  writes but keeps reading. Two slots stay open - the registered entity and the
  refund choice.
- Prohibited goods list written into the Terms with statutes, plus a
  "restricted with conditions" list (alcohol, NAFDAC-registered products,
  refurbished goods).
- Refund options A/B/C/D compared in `tasks/legal-brief.md` §6.1 with a
  recommendation (D with a published four-case floor).
- `/privacy` and `PRIVACY.md` now name the controller, the address, the 30-day
  target, and the controller/processor split for trader customer records.

## Verified
- Client `lint` 0 errors and `build` passes (only `privacy.tsx` changed in code).
- No server change in this round.

## Still open
- Refund choice (A/B/C/D-with-floor) - blocks Terms clause 9.
- Registered entity name and number - blocks publishing `/terms` at all.
- `privacy@ownashop.com` alias, NDPC registration, DPA, sub-processor list.

# Terms page, refund floor, DPA draft and the deletion fix (2026-12-15)

## Decisions applied
- Refunds: D with a published floor; outage threshold **7 days**.
- Prohibited item found: **pause** online payments.
- Data requests: **privacy@ownashop.com**.
- Entity: **private limited liability company**, so the Terms page ships as a
  draft until incorporation completes.
- Governing law / courts: accepted as recommended.

## Built
- `client/src/lib/legal.ts` - entity facts in one place (`registeredName`,
  `rcNumber`, address, governing law, courts). Empty registration fields mean the
  Terms are not in force; filling them is the only change needed to publish.
- `client/src/routes/terms.tsx` - the 16-clause Terms page, live at `/terms`,
  with a "Draft - not yet in force" banner and `noindex` while registration is
  pending. Linked from `/privacy` and `/cookies`.
- `client/src/lib/constants.ts` - `PRIVACY_EMAIL`, separate from support.
- `/privacy` + `PRIVACY.md` - controller named, `privacy@ownashop.com` published,
  sub-processor list added, "some of them store it outside Nigeria" disclosed,
  and the deletion row now names customers, invoices and payments.
- `server/src/services/account.service.ts` - **real bug**: `deleteTenantData` did
  not delete customers, invoices, payments, stock adjustments or location
  activity, so deleting an account left every customer's personal data behind
  while `/privacy` promised immediate deletion. Now deleted with the tenant; the
  unverified-account retention job gets the same fix for free. Account export
  now includes stock adjustments.
- `tasks/legal-drafts.md` - DPA draft (parties, purpose, obligations, 24-hour
  breach notice so the trader can meet the 72-hour NDPA s.40(2) clock,
  sub-processors, transfers, deletion, and an explicit list of what the DPA does
  *not* promise).
- `tasks/legal-brief.md` - decisions recorded; CAMA incorporation requirements
  (single member allowed, minimum issued share capital NGN 100,000, quarter paid
  up); counsel list extended with the refund-floor and pre-incorporation
  questions.

## Verified
- Server `npx tsc --noEmit -p src/tsconfig.json` clean.
- Client `npm run build` passes; `npm run lint` 0 errors.
- `/terms` rendered in the browser: 16 clauses, no placeholder markers, arrows
  render, `privacy@ownashop.com` present, no horizontal overflow at 390px.
- Deletion verified live on staging (2026-12-15): a test account with a customer
  record was deleted through `DELETE /v1/auth/account`; the response was 200 and
  MongoDB showed 0 rows left for user, account, session, member, tenant,
  organization, customer, invoice and payment. This also caught and confirmed
  the ObjectId fix (#26) - before it, the same call returned 401.

## Deferred until official launch (beta first)

The owner's position (2026-12-15): this is still a developing product and will be
beta-tested with users before an official launch. These wait for launch:

- Registered company name + RC number, then publishing the Terms for real
  (`client/src/lib/legal.ts`). The page stays a labelled draft and `noindex`
  until then.
- Terms and DPA review by counsel.
- Price-change notice figure (30 days) to confirm.

## Applies during beta too (not deferred)

Beta with real users still means collecting real personal data, so:

- `privacy@ownashop.com` must exist and receive before beta users are told about
  it - `/privacy` already prints it.
- NDPC registration and fees: the threshold counts people whose data you hold in
  any six months, beta included, so a busy beta can cross it before launch.
- A short beta agreement (or the draft Terms with a beta clause) should be what
  beta users accept, since the full Terms are not in force yet.
- Product image cleanup and retention jobs keep running.

# Beta readiness plan (2026-12-15)

Assessed readiness for real beta users: closed beta is close, public launch is
not (no registered company, Terms not in force, NDPC not started).

- `tasks/beta-readiness.md` - the P0/P1/P2 checklist with owners.
- `tasks/beta-agreement.md` - draft agreement for beta users, with the owner
  questions it needs answered.
- `tasks/data-request-process.md` - the 30-day process, the trader vs trader's
  customer split, the request log, and the 72-hour breach duty.
- `tasks/ndpc-registration.md` - what the NDPC filing needs; blocked on CAC.

Done here: the documents. Not done: the mailbox, the filing, the beta-acceptance
UI, and a health-check alert (all owner or dashboard actions).

# Ink & Lime dashboard redesign (2026-12-17)

Branch `design/ink-lime-dashboard` (not pushed until owner review). Direction and
token rules are in `DESIGN.md`; durable choices in `.agents/memory/decisions.md`.

- [x] Remap theme tokens in `client/src/index.css` (canvas, ink + lime, chrome,
      semantic variables, dark overrides) and add Urbanist via Fontsource.
- [x] Restyle shared primitives: pill buttons, `rounded-2xl` cards, `StatBlock`
      KPI tiles with icon/action/tones, segmented control, `DataTable`,
      badges, inputs/selects, drawer/footer, sidebar, navbar, shell layout.
- [x] Rework dashboard home: KPI row, sales trend line/area chart, conic rings,
      payment-method breakdown, recent invoices, stock watch, first-sale hero
      and setup checklist for tenants with no payments yet.
- [x] Rework Products and Invoices list headers/tiles/filters/empty states;
      remove dashboard eyebrow labels and restyle headings across sibling
      screens with the new tokens.
- [x] Verify: `npm run lint` (0 errors, 2 pre-existing warnings), `npm run build`,
      Playwright screenshots at 1280 (light/dark, empty + populated), 768, 390,
      320 overflow check; contrast ratios AA+ for text pairs.
- [x] Polish round: dark ink-ramp overrides, `StatBlock` `negative` tone, shared
      `EmptyState` rolled out (customers, invoices, payments, products, transfers),
      payments KPIs/filters, status-out button dark text, `rounded-3xl` sweep,
      help/reports/settings typography, marketing/auth logo visibility in dark.
- [x] Re-verify after polish: lint (0 errors, 2 pre-existing warnings), build,
      Playwright 1280/390/320 light+dark screenshots, no horizontal overflow.
- [x] `StatStrip` shared KPI row: horizontal snap scroll on mobile (320/390),
      grid from `sm` up; applied to every `StatBlock` row. Verified scrollable
      with `tabindex=0` at 320/390 and a plain grid at 768/1280.
- [ ] Reviewer pass on the polish diff (no subagent tool available in this
      environment; owner may run the reviewer separately).
- [ ] Owner review of branch `design/ink-lime-dashboard`; push/merge after sign-off.

# E2E smoke in CI (2026-12-17)

Plan: automate a thin cross-boundary smoke (login, seeded data renders, public
invoice page) and run it in GitHub Actions against the real API + Mongo.

- [x] `server/src/scripts/seed-e2e.ts`: sign up/sign in a verified owner, seed a
      trial subscription, store, product, customer, invoice + part payment, and
      write `client/.e2e-seed.json` for the specs.
- [x] Extend `client/e2e/smoke.spec.ts` with the seeded authenticated walk and
      the anonymous public invoice page.
- [x] Add a `Client (e2e smoke)` job to `.github/workflows/ci.yml` (Mongo replica
      set, API on 3800, Playwright chromium).
- [x] Verify locally (5/5 specs pass), clean the seeded tenant, update docs.
- [x] Invoice creation through the form added to the smoke; the offline queue only covers recording payments, so invoice creation stays a UI spec.

# Offline payment replay e2e (2026-12-17)

- [x] Queue a cash payment while offline, go online, assert the queue drains and
      the payment appears exactly once on the invoice (npx playwright test 7/7).
- [ ] Open and merge the PR.

# Overdue transfer alerts + shelf/bin locator (2026-12-17)

- [x] Add `transfer_overdue` notification type and overdue in-transit transfer sweep to
      `notification-cron.ts` (deduped per transfer); integration test.
- [x] Add optional `binLocation` to product/variant stock rows (model, Zod schemas, service
      summary/listing, client types/validation).
- [x] Product form inputs for shelf/bin per location (flat + variants), product detail display,
      and "Shelf / bin" column on the location view.
- [x] Server typecheck, targeted tests (38 pass), client lint/build/tests (63 pass), docs updated.

# Pick list on invoices and transfers (2026-12-17)

- [x] Server: `libs/pick-list.ts` (`findStockBinLocation`, `buildInvoicePickList`); invoice
      detail returns `pickList`, transfer detail returns `fromBinLocation`.
- [x] Client: `libs/pick-list.ts` helpers, `features/pick-list/pick-list.tsx` checklist
      (tick-off persisted per document, filter/search, scan SKU to tick), wired into invoice
      detail and requested transfer detail.
- [x] Tests: server unit (`pick-list.test.ts`), integration (`pick-list.integration.test.ts`),
      client unit (`pick-list.test.ts`); Guide/memory updated.

# Supplier purchase orders (2026-12-18)

- [x] Server: `Supplier` and `PurchaseOrder` models/types, Zod schemas, services,
      controllers and routes (`/v1/suppliers`, `/v1/purchase-orders`) with role and
      subscription gates, audit actions, `PO-0001` references.
- [x] Shared stock math in `libs/stock-levels.ts`; purchase orders receive stock via
      `restock` adjustments, `receipt` location activity, product summary refresh and
      `products` cache bump. Stock transfer service reuses the shared helper.
- [x] Client: validations, status labels, `libs/purchase-order.ts` helpers, supplier/PO API
      hooks, **Buy** sidebar group, suppliers page, PO list/new/detail pages, `receipt`
      location activity icon, route loaders.
- [x] Tests: server unit (`purchase-order.test.ts`), server integration
      (`purchase-order.integration.test.ts`, incl. HTTP role gates), client unit
      (`purchase-order.test.ts`).
- [x] Docs: `Guide.md` module + data model + client scope, `.agents/memory/decisions.md`.
- [x] Merged in PR #81 (`06828dc`).

# Restock suggestions, PO overdue alerts, supplier WhatsApp share (2026-12-18)

- [x] Server: `libs/restock.ts` (reason + suggested quantity from velocity, threshold,
      lead time, and incoming open POs) + unit tests; `GET /v1/purchase-orders/suggestions`
      returning product/location restock suggestions with last supplier and cost.
- [x] Server: `purchase_order_overdue` notification type and `runNotificationCron` sweep for
      ordered/partially received POs past `expectedAt` (deduped per PO); update tests.
- [x] Client: restock suggestions card on the purchase orders page with prefilled
      "Create PO" links; new-PO page accepts prefill query params; WhatsApp order message on PO
      detail.
- [x] Verification: server typecheck + targeted/full tests, client lint/test/build; docs.
- [x] Open and merge PR #82.

# Subscription cancellation and renewal management (2026-12-18)

- [x] Server: `cancelledAt` on `Subscription` (set on trial/paid cancel and provider
      non-renewing webhooks, cleared on successful payment or new trial; returned by
      `GET /v1/subscriptions/current`); trial reminder/closure logic skips cancelled trials.
- [x] Server: `POST /v1/subscriptions/resume` (owner) re-enables the Paystack subscription
      via `enableSubscription` and restores `active` / `willRenew: true`; `502` with no local
      change when Paystack fails. Integration + workflow-logic tests.
- [x] Client: billing page distinguishes cancelled trials, uses accurate trial vs paid
      cancel copy (refund terms link), adds "Resume renewal" for `non_renewing`, and only
      offers plan checkout when the server allows it (none/expired/trialing).
- [x] Verification: full server suite (213 passed), client lint/tests/build, PR #83 merged
      (`137f210`).

# Past-due recovery: card update link and billing email links (2026-12-18)

- [x] Server: `paystackProvider.getSubscriptionManageLink` (`GET /subscription/:code/manage/link`);
      `POST /v1/subscriptions/card-link` (owner) returning a hosted Paystack card-update URL
      for active/past-due plans with a provider subscription; `502` on provider failure.
      `GET /v1/subscriptions/current` exposes `canUpdateCard`.
- [x] Server: trial-ending, trial-ended, and dunning emails link to
      `/dashboard/settings/billing` instead of `/onboarding?step=4` (onboarded owners were
      bounced to the dashboard).
- [x] Client: billing page adds "Update card" (primary when past due) that requests the
      link and redirects to Paystack; past-due copy explains the retry and update path.
- [x] Help FAQ + Guide + memory docs; server/client tests; lint/test/build.
- [x] Open and merge PR #84 (`35695a3`).

# Supplier returns and partial cancellation (2026-12-18)

- [x] Server: per-line `returnedQuantity` and `cancelledQuantity` on `PurchaseOrder` items;
      `POST /v1/purchase-orders/:id/return` (owner/manager) decrements the delivery location's
      sellable stock, writes a `supplier_return` adjustment, logs `supplier_return` location
      activity, refreshes summaries and bumps `products` cache; rejects returns above received
      or current stock.
- [x] Server: extend `POST /v1/purchase-orders/:id/cancel` with optional per-line `items` so
      ordered / part-received orders can cancel all or part of the unreceived quantity; closing
      the order sets `cancelled`, partial cancellation keeps it open with reduced remaining.
      Receiving and restock suggestions respect cancelled quantities.
- [x] Client: PO detail adds Return to supplier dialog and partial-cancel quantities; line cards
      show received/returned/cancelled/remaining; API hooks and helpers updated; Help FAQ.
- [x] Tests: server unit (`planPurchaseOrderReturn`, `planPurchaseOrderCancellation`, receipt
      with cancelled qty) + integration + HTTP role gates; client unit helpers.
- [x] Docs: Guide + decisions memory.
- [x] Verification: server typecheck + full serial suite (219 passed), client lint/test (79 passed)/build.
- [x] Open and merge PR #85 (`506c44d`).

# Launch hardening (2026-12-20)

- [x] Server: canonical lowercase email on Better Auth user creation (covers OAuth) alongside
      existing registration/invite normalization; `libs/email-normalize.ts` planner + unit tests;
      `npm run migrate:normalize-emails` backfills legacy `user`/`invitation` rows, reports
      case-duplicate conflicts instead of merging, supports `--dry-run`.
- [x] Ops: `npm run typecheck` script added and CI typecheck uses it; confirmed stale-`sending`
      email recovery already ships in `startEmailCron`.
- [x] Docs: Guide migration, verification commands, and Known gaps/PRD gaps refreshed (home
      dashboard, location management, audit log, transfers already exist); decisions memory.
- [x] Verification: server typecheck + full serial suite (223 passed); open and merge PR #86 (`dac50c6`).

# Offline sale capture v1 (2026-12-20)

Scope: offline invoice creation + existing offline cash/manual payment queue; card payments and
online checkout stay online-only. Device storage uses IndexedDB for cached catalogue and pending
invoices, cleared on sign-out/account switch. Stock conflicts are rejected by the server and stay
in the outbox for the trader to adjust and retry.

- [x] Server: optional `idempotencyKey` on `createInvoiceSchema`; unique sparse index and field on
      `Invoice`; replay fast path and duplicate-race rollback in `createInvoiceService` (token/payUrl
      reconstructed from `tokenVersion`, no duplicate side effects); controller returns `200` on
      replay. Fix inverted stock sign in `applyStockMoves` (positive moves now deduct, negative
      restore) discovered while testing offline invoice stock deductions.
- [x] Server test: `offline-invoice.integration.test.ts` covers first create, stock deduction,
      replay with same key (same invoice/token/payUrl, stock deducted once, one audit row), and a
      new key creating a second sale; added to serial test script.
- [x] Client storage: `lib/offline-db.ts` (IndexedDB `ownashop-offline`: `catalogue` per-user
      snapshot, `outbox` pending invoices) + change events; clear device data on logout, onboarding
      logout, access-removed logout, and account deletion; account-switch marker clears previous
      user data.
- [x] Client catalogue: cache customers/stores/products when live queries succeed; fall back to
      cached lists offline on `/dashboard/invoices/new`; show offline/cached banner and handle no
      cache gracefully.
- [x] Client invoice capture: always send an `idempotencyKey`; offline (or `ApiError.status === 0`)
      queues the invoice in the outbox with display snapshot; online success navigates as before.
- [x] Client sync + resolve: `useSyncPendingInvoices` replays pending items (invoices before
      payments), removes on success, keeps transient/network/auth failures pending, marks 4xx
      conflicts as needs-attention with the server message; invoices list shows a "Saved on this
      phone" section and a resolve modal to edit quantities, retry, or discard.
- [x] Client tests: outbox/IndexedDB logic with `fake-indexeddb`; clear-on-logout/account-switch.
- [x] Docs: `Guide.md`, `PRIVACY.md`, `/privacy`, `/cookies`, Help FAQ; decisions memory.
- [ ] Verification: server typecheck + full serial suite; client lint, tests, build; PR + CI green.


# Customer statement (2026-12-20)

Scope: `tasks/customer-flow-plan.md` Phase 2 item 12 — a read-only, no-login statement of a customer's bills and balances, shared by the trader over WhatsApp or a copied link. No payment collection on the statement itself (each open bill links to its existing `/pay/:token` page).

## Plan
- [x] Server token + model: `libs/customer-statement-token.ts` (`createStatementToken(customerId, version)` HMAC, constant-time `statementTokenMatches`, `customerStatementUrl`); `statementTokenVersion` (default 0) on Customer so bumping it revokes old links. Path is `/statement/:customerId/:token`, validated by recomputed HMAC (no hash lookup/backfill; token is unforgeable and only the opaque id is in the path).
- [x] Server render: extract shared HTML helpers/layout from `libs/invoice-page.ts` into `libs/public-page.ts` (pure move; invoice page output unchanged). New `libs/customer-statement.ts` renders business header, customer name, total billed / paid / outstanding / credit-on-account, and the bill list (number, date, due date, total, paid, balance, status chip incl. Overdue when overdue). Excludes drafts and voided bills. Open bills link to `/pay/<recomputed token>`; paid bills do not.
- [x] Server data + route: `services/customer-statement.service.ts` (`getPublicStatementService` checks valid ObjectId, active customer, HMAC; loads business branding from the latest bill's store, falling back to the tenant's first store, plus owner contact phone; aggregates totals over all included bills, lists latest 100). Public router `/statement` with the same 120/15-min limiter and `Cache-Control: no-store`. `GET /v1/customers/:customerId` adds `statementUrl` to its body; `POST /v1/customers/:customerId/statement-link/rotate` (owner/manager) bumps `statementTokenVersion` and returns a fresh `statementUrl`.
- [x] Client: add `statementUrl` to `CustomerDetailResponse`; "Statement" button on customer detail (WhatsApp prefilled to the customer's number), copy-link button, and a "Reset link" button with confirmation; message helper in `libs/customer-statement.ts`.
- [x] Tests: server unit (`libs/customer-statement.test.ts`), server integration (`customer-statement.integration.test.ts`: valid link, tampered/missing/inactive 404, drafts+void+other-tenant excluded, totals, open bill pay link works, no-store header on 200 and 404, statementUrl in customer detail, rotate revokes old link), client unit for the share message. Add new server tests to the serial test script.
- [x] Docs: `Guide.md`, `tasks/customer-flow-plan.md`, `tasks/todo.md`, `.agents/memory/decisions.md`, Help FAQ.
- [x] Verify: server typecheck + full serial suite, client lint/test/build; reviewer pass addressed; PR pending.

## Verification
- `cd server && npx tsc --noEmit -p src/tsconfig.json` — clean.
- Server full serial suite with `TEST_MONGO_URI` (dev Atlas URI) — 229/229 pass, including the new customer-statement unit (4) and integration (1) tests.
- Client: `npm test` 89/89 pass across 19 files (4 new statement share-helper tests), `npm run lint` 0 errors (2 pre-existing warnings), `npm run build` passes.
- Reviewer round (CHANGES → addressed): "View bill" is now a 44px pill with AA-contrast `#124a31` (dark/print variants) and an `aria-label` per bill; shared palette/overdue chip moved into `libs/public-page.ts`; added owner/manager `POST /v1/customers/:customerId/statement-link/rotate` + audit row + "Reset link" modal; client hides statement controls if `statementUrl` is missing; store branding lookup is tenant-scoped; part-paid rows show "paid ₦X of ₦Y"; integration test covers cross-tenant exclusion, no-store on 404s, and rotation via the endpoint; Guide Paystack paragraph restored to the invoice section.
- Note: overdue chip takes precedence over "Part paid" for part-paid bills past their due date; `invoice-page.ts` output unchanged after moving the shared layout into `public-page.ts` (its tests still pass).
- Re-verified after review fixes: server typecheck, statement unit + integration tests, client tests/lint/build all pass.
- PR/CI/merge pending.

# Carried balance consolidation (2026-12-20)

Scope: fix the statement/carry double-count flagged in review. Carrying a previous balance is now
a consolidation: older open bills close as `carried` and their debt moves onto the new bill, so
the same money is counted once everywhere.

- [x] Server model/types: `carried` invoice status; `carriedOutKobo` (default 0) and
      `carriedFrom[]` (`{ invoiceId, amountKobo }`) on `Invoice`; `carried`/`carried_back` events.
- [x] Server math: `invoiceBalanceKobo` (total - paid - carried out) and object-arg
      `nextInvoiceStatus` returning `carried` when payments + carry settle a bill.
- [x] Server create: `carryPreviousBalance` runs in one transaction, closes older open bills,
      copies their balances into `carriedBalanceKobo`/`carriedFrom`, and cancels source reminder
      workflows after commit.
- [x] Server void/payment/refund: `carried` bills cannot be voided directly (409); voiding an
      unpaid newer bill restores sources with `carried_back`; allocation/reversal use
      `invoiceBalanceKobo`/`carriedOutKobo` so refunds reopen only the uncarried part.
- [x] Server aggregates/rendering: invoice list summary, statement billed total, and CSV export
      net out `carriedBalanceKobo`; statement includes carried bills with a "Carried forward"
      chip; public bill page shows carried state/notice and "Carried forward" row.
- [x] Migration: `npm run migrate:carried-balances` reconciles legacy carried invoices
      (idempotent, `--dry-run` supported).
- [x] Client: `InvoiceStatus`/events/summary types, status labels/classes, filter option, carried
      notice and hidden cancel on detail, carried amount display on lists/customer detail, new
      invoice copy and Help FAQ updated.
- [x] Tests: server unit (`libs/invoice.test.ts`, `invoice-page.test.ts`,
      `customer-statement.test.ts`) + integration `carried-balance.integration.test.ts`
      (balances, aging, summaries, statement, blocked void, combined payment, refund reopen,
      void restore) added to the serial suite; client `status.test.ts`.
- [x] Docs: `Guide.md`, `README.md`, `tasks/customer-flow-plan.md`, decisions/lessons memory.
- [x] Review fixes (round 2): migration skips `void`/`draft`, credits overpayment to customer
      credit, shrinks succeeded payment allocations by the credited amount so later
      refunds/chargebacks reduce credit, cascades shrinks into newer bills that carried the
      legacy bill, computes inside the transaction, and `--dry-run` projects credits/cascades;
      statement notes the carried-out portion on refund-reopened bills; tests cover void/draft
      skip, overpayment credit plus post-migration refund, legacy carry chaining, dry-run
      projections, and blocked void of a refund-reopened source.
- [x] Review fixes (round 3): migration also includes legacy payments with empty allocations,
      caps each allocation shrink at its unreversed portion, dry-run shares an in-memory invoice
      overlay across candidates (multi-legacy chain matches the real run), and
      `reversePaymentAcrossInvoices` routes any clamped reversal excess to customer credit;
      tests cover empty-allocation refunds, prior partial refunds across two payments, and a
      post-migration chargeback.
- [x] Verification: server typecheck + full serial suite (234 tests); client lint/test/build; PR update.
