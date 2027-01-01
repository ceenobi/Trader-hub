# Decisions

Durable product and technical decisions. Append new entries at the top.
See `.agents/memory/index.md` for the format and rules.

## Package manager is Yarn 4 (Berry) for `server/` and `client/` — 2027-01-01

- **Context:** The repo had two independent npm packages (`server/` and `client/`)
  with `package-lock.json`; CI and Render enforced an install-script allowlist via
  `npm ci --ignore-scripts` + `npm rebuild bcrypt esbuild`.
- **Decision:** Use Yarn 4.18.0 via Corepack (`packageManager: yarn@4.18.0`) in
  both packages, each with its own `yarn.lock` and `.yarnrc.yml`
  (`nodeLinker: node-modules`, `enableScripts: false`). Yarn 4 blocks dependency
  build scripts by default; the allowlist moves to `dependenciesMeta.*.built`
  (`bcrypt`, `esbuild` on server), so `yarn install --immutable` replaces the npm
  ci/rebuild two-step in CI and Render. npm `overrides` becomes Yarn
  `resolutions` (`minimatch: ^11.0.28`). Script flags are passed without npm's
  `--` separator (`yarn admin:grant --email ...`). Lockfiles were converted via
  old `package-lock.json` → Yarn v1 format → Yarn 4 migration to preserve exact
  resolved versions instead of re-resolving within ranges. Vercel detects
  `yarn.lock`; existing Render services need their dashboard Build/Start commands
  updated (`corepack enable && yarn install --immutable`, `yarn start`).
- **Consequences:** Only `bcrypt` and `esbuild` run install scripts. Server
  `minimatch` resolved 11.0.28 → 11.0.33 (still within `^11.0.28`); all other
  previously locked versions preserved. `package-lock.json` files are removed
  and historical `tasks/` / `Guide.md` / `Progress.md` npm references are left
  untouched. Dependabot keeps using its `npm` ecosystem, which reads `yarn.lock`.

## Beta staging smoke passed with the agreement gate default-off — 2027-01-01

- **Context:** PR #149 merged into `staging` at `085cd88`; the owner wanted a
  safe staging smoke without touching production or publishing draft legal
  text.
- **Decision:** Smoke runs only on staging with a disposable trader and
  Paystack test mode, recording only date/environment/commit/pass-fail. Keep
  the gate default-off and defer gate-active checks until counsel-approved
  catalog copy exists. In Paystack test mode, dummy settlement details are
  rejected for subaccount creation, so link only the temporary smoke tenant
  to an existing staging test subaccount for checkout while keeping the test
  payout account fallback; clean up through account deletion and verify all
  tenant/auth rows and login access are gone.
- **Consequences:** Staging smoke passed 2027-01-01 at `085cd88` (UI gate-off
  and disclosures, disposable onboarding/trial, public test-card checkout,
  staging webhook `200` applied once, signed duplicate `200` `duplicate` with
  unchanged totals, fake callback not paid, cleanup verified). Production
  remains untouched pending explicit owner approval; activation stays blocked
  on counsel-approved wording/version/effective date.

## Beta agreement gate is versioned, server-catalogued and default-off — 2027-01-01

- **Context:** Beta users need a versioned agreement recorded against them, but
  no counsel-approved wording exists yet and draft text must not be published.
- **Decision:** `BETA_AGREEMENT_VERSION` is optional and unset by default. The
  immutable approved-document catalog in `server/src/libs/beta-agreement.ts`
  ships empty; a non-empty env version with no exact catalog entry (or a
  mismatched entry version) throws at startup. `GET /v1/legal/beta-agreement`
  is public, `no-store`, and returns `{ enabled: false }` while off or the exact
  document while active; `/beta-agreement` renders the same states. When active,
  registration and every invite-acceptance path require the exact active
  `betaAgreementVersion` before lookup/claim/creation (`400` with
  `"Review and accept the current Beta Agreement to continue."`). Successful
  acceptance stores `betaAgreementVersion` and server-time
  `betaAgreementAcceptedAt` on the user and, for invite joins, atomically on the
  invitation; `releaseInvite` unsets evidence on downstream failure. Existing
  accounts are not retroactively prompted and duplicate registration never
  overwrites evidence. A pre-Better-Auth Express guard permanently blocks the
  unused `/api/auth/organization/*` plugin endpoints (the app owns teams,
  invitations, store scoping and audit through `/v1`; plugin hooks also reject
  create/invite/accept), and while active rejects `POST
  /api/auth/sign-up/email`, `/api/auth/sign-in/email-otp`,
  `/api/auth/email-otp/send-verification-otp`, `/api/auth/sign-in/social` and
  `/api/auth/callback/*` with `403 no-store`. `emailOTP` sets
  `disableSignUp: true` (OTP sign-in can never create an account, even gate
  off), `organization({ allowUserToCreateOrganization: false })` is set,
  Google is omitted server-side and `/v1/auth/providers` returns `google:false`
  (no post-OAuth interstitial); forms hide Google and require a checkbox, and
  callers stay blocked while status is loading/errored. Account export includes
  user and invitation evidence fields.
- **Consequences:** Activation is blocked on counsel-approved wording, immutable
  version id and effective date, added as a new catalog entry and enabled first
  on staging (`tasks/beta-agreement.md`, `DEPLOY.md`). Rollback is unsetting the
  env var; evidence remains historical. Enabling the gate disables Google
  sign-in entirely for that period. Never publish draft/placeholder legal text
  or edit an accepted version; publish a new version instead.

## Beta offline scope is final at cached catalogue plus local outbox — 2027-01-01

- **Context:** Earlier notes left server invoice list/detail caching and TanStack
  Query persistence as "next steps", which would put financial records on the
  device and change the privacy posture.
- **Decision:** Beta offline capture stays at cached customers, locations and
  products, invoices created or saved on the device awaiting sync, queued
  cash/manual payments, and an account marker. Do **not** cache the server
  invoice list or invoice details, do not add query persistence, and keep card
  payments/online checkout online-only. `/privacy`, `/cookies`, Help,
  `PRIVACY.md`, `tasks/beta-readiness.md` and `Guide.md` state this explicitly.
- **Consequences:** Pages showing server invoice records require a connection;
  local outbox/invoice creation and cash/manual queue still work offline and
  clear on sign-out, account deletion, or account switch.

## Optional AI order capture names OpenCode inference API as sub-processor — 2027-01-01

- **Context:** Optional AI order capture sends pasted text, photos and voice
  notes to configured AI providers; the privacy documents did not name them.
- **Decision:** Disclose OpenCode's inference API as the AI sub-processor:
  DeepSeek extracts order details from text and photos, Whisper transcribes
  voice notes. It is active only when the deployment configures AI and the
  business owner enables it; the provider receives the submitted text, photo or
  voice; Ownashop does not store order photos on its servers. `/privacy`,
  `PRIVACY.md`, `Guide.md` and `DEPLOY.md` state this; KYC/Prembly wording is
  preserved.
- **Consequences:** Legal review of OpenCode/DeepSeek/Whisper data-processing,
  retention and cross-border terms remains an owner blocker before enabling
  live capture in production; provider credit is also still required.

## Beta smoke uses staging, disposable trader data and Paystack test mode only — 2027-01-01

- **Context:** Beta readiness needs an end-to-end staging check without touching
  production or leaving test accounts behind.
- **Decision:** Staging smoke creates a clearly labelled disposable trader and
  test records, uses Paystack **test mode** checkout/webhook only, verifies the
  staging webhook returns `200` and paid state is idempotent, then removes temp
  staff/invites and deletes the temp owner (plus cancels any test-mode
  subscription). Record only date, commit, environment and result metadata in
  `tasks/smoke-test.md` §6; never record emails, phones, card details, cookies,
  TOTP values or secrets. Gate-active checks run only after counsel-approved
  copy exists in the catalog.
- **Consequences:** Production changes and live Paystack flows remain out of
  scope until explicit owner approval; the real-dispute item stays open.

## Tiered KYC verification v1 is threshold-triggered and Prembly-backed — 2026-12-30

- **Context:** Traders need a path to lift online-payment limits once lifetime
  online collections grow, without making KYC a signup gate or blocking
  informal traders from using cash/manual invoices.
- **Decision:** Tier 1 threshold is ₦25m (`2_500_000_000` kobo) lifetime
  successful **online** invoice collections per business, counted from applied
  Paystack invoice-payment webhooks regardless of later refunds/chargebacks;
  warning at 80% (₦20m) with one deduped in-app notification and email.
  Reaching the cap or a checkout that would cross it blocks new online
  checkouts before pending-payment creation and falls back to bank transfer
  with the existing paused-payments message; cash/manual/offline/recorded
  transfers keep working. Tier 2 (₦75m), CAC and proof of address are deferred.
  Tier 1 is verified with BVN or NIN through a Prembly adapter
  (`PREMBLY_SECRET_KEY`, `test_sk_`/`live_sk_` prefix selects sandbox/live
  provider-side on `https://api.prembly.com` and any other prefix fails startup;
  `X-API-Key`; only the ID number is sent, name/DOB compared locally): `00` match
  (normalized names + same-day DOB) verifies, `01` rejects `no_record`, `07`/
  `08`/unknown DOB go to manual review, `02`/`10`/`99`/network retry up to 3
  times with bounded backoff, and `03`/`04`/`05`/unconfigured return 503
  without consuming a failed attempt. Submissions are owner-only, have a
  unique active slot per tenant, ~3 failed attempts per rolling 24h, and store
  only the result, provider reference and masked last 4 digits — never raw
  BVN/NIN, provider records or photos. Both `admin` and `super_admin` may
  list and approve/reject manual-review submissions (exact `APPROVE`/`REJECT`
  confirmation, optional approve / required reject reason, idempotent
  `{ changed }`, audited, trader notified + emailed). Account deletion removes
  verification submissions; owner export includes masked history.
- **Consequences:** KYC stays optional until online volume crosses the
  threshold. Manual review by either staff role is required for ambiguous
  provider results; verification submissions cannot be resubmitted while one
  is pending or under review. `/privacy`, `PRIVACY.md` and `.env.example` list
  Prembly and the retention rules; deployment needs `PREMBLY_SECRET_KEY` set
  or submissions answer 503.

## Semble MCP adopted for first-move code navigation — 2027-01-01

- **Context:** Evaluated MinishLab Semble (local CPU hybrid code search served
  over MCP) against real queries on this monorepo to cut agent context usage.
- **Decision:** Installed `semble[mcp]` as a uv tool (`~/.local/bin/semble`,
  v0.9.2) and registered it as a global OpenCode MCP server in
  `~/.config/opencode/opencode.jsonc` under `mcp.servers.semble`. Use it for
  concept-to-code navigation ("where is X handled?"); always use grep/ripgrep
  for coverage or audit questions ("every call site of X") because semantic
  top-k results are not exhaustive (verified: 5 of ~22 `bumpListGeneration`
  call sites returned).
- **Consequences:** Warm queries ~1.6s, navigation snippets ~90% smaller than
  file reads; docs-content search is weaker than code search (missed AGENTS.md
  at k=5), so treat docs hits as leads, not answers. First MCP launch can
  exceed OpenCode's 30s handshake timeout when uv resolves cold — the extra is
  now cached, so startup is warm. Undo: remove `mcp.servers.semble` from the
  global config, `uv tool uninstall semble`, `semble clear` for index cache.

## Admin support actions are local-record-only and super-admin-gated — 2026-12-29

- **Context:** Staff needed safe recovery for failed webhook deliveries, dead
  email failures, and drifted subscriptions without exposing customer content
  or giving admin routes provider credentials/API calls.
- **Decision:** Add four `super_admin`-only Phase 3 mutations
  (`webhook-events/:eventId/retry`, `email-queue/:emailId/retry`,
  `businesses/:tenantId/subscription/reconcile`, `.../apply-payment`). Each
  requires a trimmed 1–300 char reason and an exact confirmation phrase
  (`RETRY`/`RECONCILE`/`APPLY`), returns only `{ changed }` with `no-store`,
  is idempotent/no-op-safe, and writes one service-owned audit row
  (`webhook_event_retried`, `email_queue_retried`, `subscription_repaired`)
  only on an actual change. No route calls Paystack/Brevo/QStash. Webhook retry
  only replays failed `charge.success` events with a reference against a
  matching pending local subscription (preferred) or invoice payment through
  the existing idempotent processors with a `localOnly` option that commits
  local state but skips workflow cancellation, analytics, notifications,
  receipt email and the processor audit row; it uses the verified delivery
  time as `paidAt`, and all other shapes return 409 or no-op. Email retry never
  selects recipient, subject, body or error text; dead failures are atomically
  requeued with a fresh retry budget (maxRetries raised to at least 1) and
  cleared error fields, retrying failures are made due now without changing
  counters, `sent`/`sending` return 409, and the cron owns delivery.
  Subscription reconcile derives status from stored local dates (including
  inverse expired recovery and missing `trialEndsAt` backfill); apply-payment
  restores from the latest succeeded local `SubscriptionPayment` with a future
  `periodEnd`, mirrors webhook activation (only a currently `non_renewing`
  subscription stays non-renewing; a cancelled trial or expired row with a
  covering payment becomes active renewing and clears `cancelledAt`), never
  shortens an existing period end and clears stale trial/dunning workflow run
  IDs. Client mirrors these rules with a shared dialog, read-only notes for
  `admin`, and query invalidation limited to affected admin queries.
- **Consequences:** Support can repair stuck local state without provider
  access or sensitive data exposure. Provider-only repair (other event types,
  mismatches, charges not recorded locally) remains Paystack-dashboard work.
  Production rollout needs explicit owner approval; Phase 3 routes must not be
  extended with provider calls without a separate design.

## Admin staff management is audited, super-admin-gated and idempotent — 2026-12-28

- **Context:** The Phase 1 admin portal only exposed GET routes and the
  `admin:grant` CLI; staff needed a safe in-portal directory and lifecycle
  controls without weakening the staff boundary or leaking credentials.
- **Decision:** Add `/admin/staff` and `/v1/admin/staff` endpoints. Reads use
  the Phase 2 pattern (`noStore`, `strictLimiter`, `verifySession`,
  `requireAdminCapability`, `admin_staff_listed` audit) and list only
  staff-role accounts with zero `member` rows through a minimal DTO. Mutations
  are `super_admin` only (`ADMIN_SUPER_ADMIN_REQUIRED`), validate strict Zod
  param/body schemas plus exact confirmation phrases, return `{ changed }`,
  write one service-owned audit row per actual change, and are idempotent.
  Staff creation reuses `grantAdmin` (`existingAccount: "refuse"`, returned
  `userId`) and returns the generated one-time password once in the response
  only. Demote/suspend/revoke-sessions/reset-2fa refuse self-action; demote and
  suspend protect the last active super admin. 2FA reset deletes Better Auth
  `twoFactor` rows, clears user-scoped `verification` records (pending
  challenges and trusted devices), sets `twoFactorEnabled: false`, and revokes
  sessions. Client `/admin/staff` mirrors these rules, shows the one-time
  password once with copy affordance but never stores/logs it, and invalidates
  only staff and admin audit queries after mutations.
- **Consequences:** Staff can now be onboarded and managed without the CLI or
  direct database access; the CLI remains the first-admin bootstrap and repair
  path, and its defaults are unchanged. Resetting a staff member's 2FA also
  invalidates their trusted devices, so they must re-enroll TOTP and sign in
  again. Client self-action hints are convenience only; the server remains
  authoritative.

## Dedicated staging preview domain replaces the generated branch alias — 2026-12-28

- **Context:** The staging client originally used the generated Vercel branch
  alias `ownashop-git-staging-cobis-projects.vercel.app`. The owner created a
  stable dedicated preview domain for staging so the URL is predictable.
- **Decision:** `https://ownashop-preview.vercel.app` is assigned to the
  `staging` branch on the `ownashop` Vercel project and linked to all
  deployments from that branch. Render staging `CLIENT_URL` matches it, and the
  branch-scoped Preview `VITE_API_URL` still points to
  `https://ownashop-staging.onrender.com/v1`. If staging uses Google sign-in,
  add `https://ownashop-preview.vercel.app` to authorized JavaScript origins.
- **Consequences:** Docs, Render, and OAuth allowlists must use the dedicated
  preview domain instead of the generated branch alias. Vercel Authentication
  remains disabled so the domain stays public.

## Promotions squash-merge to `main` and sync back into `staging` — 2026-12-27

- **Context:** `main` branch protection requires linear history, so merge-commit
  promotion PRs are rejected (405). Squash-only promotion diverges histories and
  makes the next promotion PR conflict unless the branches are kept in sync.
- **Decision:** Squash-merge promotion PRs (`staging` -> `main`); immediately
  after every promotion or hotfix on `main`, merge `main` back into `staging`.
  Feature PRs still squash into `staging`. CI runs on PRs and pushes to
  `staging`, `main`, and `master`.
- **Consequences:** `main` keeps linear history; `staging` may carry a sync
  merge commit until the next squash promotion flattens it, and remains the
  integration branch ahead of `main`. Supersedes the merge-commit promotion
  wording in the single-Vercel decision below.

## One Vercel project with `staging` branch and `main` production — 2026-12-27

- **Context:** Staging previously had its own Vercel project (`ownashop-staging`),
  duplicating configuration and drifting from production. The owner asked for
  one `ownashop` project where production deploys from `main` and staging
  deploys from a dedicated `staging` branch.
- **Decision:** Keep a permanent `staging` branch. Render `ownashop-staging`
  tracks `staging`; Render `ownashop-api` stays on `main`. The single Vercel
  `ownashop` project serves production from `main` and a preview deployment
  from `staging`; a branch-scoped Preview `VITE_API_URL` for `staging` points
  to `https://ownashop-staging.onrender.com/v1`. The staging client URL is the
  dedicated preview domain `https://ownashop-preview.vercel.app`;
  Render staging `CLIENT_URL` matches it. CI runs on pushes to `staging` and
  `main` as well as PRs. Feature PRs target `staging` and squash-merge there;
  production promotion is a `staging` -> `main` merge-commit PR; hotfixes on
  `main` are merged back to `staging`.
- **Consequences:** `ssoProtection` is disabled on `ownashop` so the public
  staging preview domain is reachable, which also makes other preview URLs
  public; never put secrets in `VITE_*`. Restoring private previews requires
  assigning a custom branch domain to `staging` and re-enabling Vercel
  Authentication with "all except custom domains". The retired
  `ownashop-staging` Vercel project was deleted by the owner on 2026-12-28;
  `ownashop` is the only Vercel project.
  Promotion creates a new merge commit on `main`, so smoke staging before
  merging and smoke production after.

## Admin password recovery is staff-only via `portal: "admin"` — 2026-12-27

- **Context:** Platform staff had no recovery path from `/admin/login` or inside
  the admin portal, while trader reset emails always linked to `/reset-password`.
- **Decision:** `POST /v1/auth/forgot-password` accepts optional
  `portal: z.literal("admin")`. With it, a reset email is queued only when the
  account has an `admin`/`super_admin` role and zero `member` rows; everything
  else returns the same generic success and sends no mail. `sendResetPassword`
  independently routes reset links by the same eligibility rule (role + no
  membership) to `/admin/reset-password?token=...`; all other accounts keep
  `/reset-password?token=...`, including staff-role accounts that belong to a
  tenant. Reset tokens stay single-use, 15-minute, and revoke all sessions;
  auth hooks continue auditing `password_reset_requested` / `password_reset`.
- **Consequences:** Client adds `/admin/forgot-password` (guest-guarded),
  `/admin/reset-password` (unguarded so a signed-in staff browser can open the
  emailed link; reset form clears the cached session before navigating to
  login), and an in-portal "Reset password" action with confirmation modal.
  Admin recovery creates no session and does not bypass TOTP 2FA. Any future
  portal-specific auth email should follow the same server-side eligibility
  check + generic response so traders cannot probe or trigger admin mail.

## Admin Phase 2 business controls are super-admin-only, independent, and audited — 2026-12-26

- **Context:** Phase 1 shipped a read-only `/admin` portal. Support needs four
  contained business controls without reopening the portal-wide mutation risk.
- **Decision:** All four Phase 2 mutations are `super_admin` only; `admin` stays
  read-only. `POST /v1/admin/businesses/:tenantId/suspend`, `/restore`,
  `/payments/pause`, and `/payments/resume` run after the existing DB-fresh
  `requireAdminCapability`, then `requireSuperAdminCapability` (403
  `ADMIN_SUPER_ADMIN_REQUIRED`), strict-Zod params/body validation, and exact
  confirmation phrases (`SUSPEND`, `RESTORE`, `PAUSE`, `RESUME`). Suspend and
  pause require a trimmed 1–300 character reason; restore and resume accept an
  optional reason. Every response returns only `{ changed: boolean }` with
  `Cache-Control: no-store`. Repeats are no-ops (`changed: false`) that write no
  audit row and preserve the original state/reason. Each actual transition
  writes exactly one service-owned audit row (`business_suspended`,
  `business_restored`, `business_payments_paused`, `business_payments_resumed`)
  with actor/role/IP/user-agent; metadata includes a trimmed reason when
  supplied (audit metadata truncates at 200 chars). The payment-pause actor
  lives in audit only; no `paymentsSuspendedBy` field or migration was added.
- **Decision (policy):** Suspension (`suspendedAt`) and online-payments pause
  (`paymentsSuspendedAt`) are independent controls: suspend/restore never
  changes payments pause and pause/resume never changes suspension. Derived
  standing precedence remains `suspended > payments_paused > active`. A
  super_admin may manually resume online payments while lost chargebacks remain
  inside the 90-day window; the next lost chargeback can auto-pause again under
  existing rules. Chargeback auto-pause rules and provider calls are unchanged.
- **Consequences:** Admin clients gate the controls with
  `canManageBusinessControls` (`super_admin` staff session with empty
  `tenantId`) and handle `ADMIN_SUPER_ADMIN_REQUIRED` by invalidating the
  session query and showing a toast. Successful controls refresh only the
  business detail, business lists, overview, and audit queries. Any future admin
  mutation should follow the same guard order, confirmation/validation, single
  service-owned audit row, no-op semantics, and `no-store` envelope. Still
  deferred: stock adjustments, AI toggle, webhook replay/retry, staff
  management.

## Client staff guards must also require no tenant membership — 2026-12-25

- **Context:** A business owner whose user row had `role: "admin"` was redirected from
  `/dashboard` into the admin routes after login, even though the server denies admin access to
  any account with a `member` row.
- **Decision:** Client staff classification uses `isStaffSession`: role `admin`/`super_admin`
  **and** empty `tenantId` (no business membership). `staffEntryPath`, `adminGateRedirect`, the
  admin login fallback, and the 2FA setup screen all use it; a staff-role tenant member stays in
  the trader app. The server remains authoritative via its fresh `member` row check.
- **Consequences:** Trader guards, admin guards, and server capability checks now agree on who
  is staff. Any future client-side staff check must use `isStaffSession`, not raw `isStaffRole`.

## Admin portal login refuses non-staff before creating a session — 2026-12-25

- **Context:** A trader could sign in successfully on `/admin/login` because the client only
  checked the role after Better Auth had already issued a session, then logged it out.
- **Decision:** `/admin/login` sends `portal: "admin"` to the existing `/v1/auth/login`. The
  server verifies eligibility (staff role with no `member` row) before calling Better Auth; a
  non-staff correct password gets 403 `ADMIN_ACCESS_DENIED_MESSAGE` with no session cookie or
  session row, while a wrong password stays a generic 401. The client keeps its post-login
  role check/logout as defense in depth only.
- **Consequences:** Admin login attempts by traders never create a session or pending 2FA
  challenge. Normal `/v1/auth/login` without the portal marker remains the trader login path,
  and any future admin login endpoint/portal marker must enforce the same rule server-side.

## Admin portal Phase 1 stays read-only with DB-fresh staff guards — 2026-12-25

- **Context:** Platform staff need an audited `/admin` portal for overview, business
  directory/detail, tenant and platform audit trails, and operations health, without exposing
  tenant records or shipping unsafe mutations first.
- **Decision:** Keep `admin` and `super_admin` as separate staff roles with no tenant membership;
  only `npm run admin:grant` creates or promotes them (first admin CLI-only, never an HTTP route).
  Every `/v1/admin/*` route and `GET /v1/auth/users` uses `noStore`, `strictLimiter`,
  `verifySession`, and DB-fresh `requireAdminCapability` (role, not suspended, TOTP
  `twoFactorEnabled`, zero `member` rows). Missing 2FA returns 403 with
  `details.code = "ADMIN_2FA_REQUIRED"`. Phase 1 exposes GET-only endpoints and screens; staff
  management, suspension/restoration, payment pause, stock adjustments, AI toggle, and webhook
  replay/retry remain Phase 2+. Every successful admin read records exactly one audit row with
  sanitized metadata and no search text or secrets. Admin login and 2FA enrollment reuse Better
  Auth (`/v1/auth/login`, `/v1/auth/2fa/enable`, `/v1/auth/2fa/confirm`) rather than adding a
  second auth provider.
- **Consequences:** Tenant owners are no longer treated as admin users and existing tests must
  seed staff accounts; staff accounts cannot be deleted through trader account deletion. The
  `/admin` client branch is separate from the trader app, uses `noindex` SEO on every route, trades
  401/403 traffic into `/admin/login` or `/admin/setup-2fa`, and signs non-staff users out.
  Future mutations must add explicit guards/audit and keep admin views derived from local MongoDB
  state.

## Tenant suspension and online-payment pause are distinct — 2026-12-25

- **Context:** Operations sometimes needs to block a business entirely, while dispute handling
  only needs to stop new online payments without locking traders out of their records.
- **Decision:** `Tenant.suspendedAt` is a full access block enforced in Better Auth session
  creation and `verifySession`, while `Tenant.paymentsSuspendedAt` only disables online checkout
  (public invoice payment stays available for bank transfer/statement). Suspending a business
  preserves its records and member rows for staff review; the service supports restore and clears
  only the suspension fields. Admin Phase 1 exposes no HTTP mutation for either field.
- **Consequences:** Suspension blocks sign-in and existing sessions without deleting data;
  support can restore the business later. Trader-facing reads/tests must distinguish the two
  states, and Phase 2 admin routes can reuse `suspendTenantService`/`restoreTenantService` with
  audit rows.

## Webhook captures are minimal and ordered by outcome — 2026-12-25

- **Context:** Admin operations health needs per-webhook visibility for debugging Paystack
  deliveries, but raw bodies, headers, signatures and customer/property payloads must not be
  retained or shown to staff.
- **Decision:** One `WebhookEvent` row is stored per verified signed delivery with provider,
  normalized event type (unsupported names sanitized/bounded), reference/tenant when known, and
  outcome. Outcome precedence is `error > mismatch > applied > duplicate > ignored`;
  `aggregateWebhookResults` prefers substantive outcomes/references and records unsupported
  normalized-null events as `ignored`. Unsigned or rejected requests store nothing. Cron jobs
  record success/error heartbeats in `CronHeartbeat` rows for operations health.
- **Consequences:** Webhook events have TTL cleanup and remain safe to expose through
  `/v1/admin/webhook-events`; provider errors still propagate/return the webhook response expected
  by Paystack while the failure is recorded. Any new webhook handler must write through this
  helper so outcome precedence stays consistent.

## Project implementation baseline refreshed — 2026-12-25

- **Context:** The project memory was synchronized with the repository snapshot after the
  implementation had expanded beyond the original API-only and PRD descriptions.
- **Decision:** Treat current source code and `AGENTS.md` as authoritative for implemented
  behavior. `PRD.md` remains the product vision, while `Progress.md` and feature guides are
  historical summaries that may lag. As of this refresh, the implemented product includes
  Better Auth and team access, stores and variants, stock transfers and adjustments, customers,
  invoices and public payment/statement links, Paystack subscriptions and disputes, suppliers
  and purchase orders, sales-velocity restock suggestions, low-stock and overdue notifications,
  audit and data-quality views, offline invoice/payment capture, AI order drafts, pick lists,
  reports, and platform administration.
- **Consequences:** Future planning must distinguish shipped behavior from deferred work, and
  memory updates should verify current routes/models/services rather than assuming
  `PRD.md`, `Guide.md`, or `Progress.md` is complete. Key deferred work includes the highest
  fidelity for offline card checkout, fully automated carrier/third-party supplier messaging,
  and further AI/ML features beyond the current draft-capture and statistical restock logic.

## Paystack renewals match by customer code and plan when the subscription code is missing — 2026-12-24

- **Context:** A live monthly renewal was charged successfully by Paystack, but the local
  subscription stayed `expired`. `subscription.create` had arrived while the business was still
  `trialing`, and the handler dropped it because it only accepted active-ish rows, so
  `providerSubscriptionCode` was never stored. The renewal (`invoice.update` /
  `charge.success`) then matched nothing, and the webhook still returned `200`.
- **Decision:** `subscription.create` records the provider codes on whichever local subscription
  row the tenant has, regardless of status; only active-ish rows move `currentPeriodEnd` from
  `next_payment_date`. `charge.success` normalization also exposes the configured plan id. A
  payment without a local checkout row resolves by subscription code first, then by stored
  `providerCustomerCode` (plus plan id for `charge.success` renewals that carry no subscription
  code), and persists the code when found. Charges with no plan and no subscription tag (trader
  `INVPAY-...` invoice payments) are never treated as renewals. Unmatched subscription-tagged
  charges log a warning while the webhook still returns `200` to stop retries.
- **Consequences:** Paystack webhooks must include `subscription.create`, `invoice.update`,
  `invoice.payment_failed`, `subscription.not_renew`, and `charge.success` (documented in
  `DEPLOY.md`). Businesses whose subscription code was previously lost can be repaired by
  replaying the verified event through the fixed handler; the existing Ownatek renewal was
  applied that way. A `200` delivery is only an acknowledgement, so reconciliation checks must
  not assume every delivered event mutated state.

## AI order capture stays a draft until the trader issues — 2026-12-22

- **Context:** Traders paste WhatsApp orders or photograph notebook pages and want them turned
  into invoices without retyping lines, but product matching and prices must stay under the
  server's rules and no AI output should create or bill anything unreviewed.
- **Decision:** Build the feature behind a vendor-agnostic `AiProvider` interface (`extractOrder`,
  `extractOrderFromImage`, `transcribe`, `embed`) with one OpenAI-compatible implementation,
  configured by `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `AI_EMBEDDING_MODEL` and
  `AI_TRANSCRIPTION_MODEL`. Without a key/model the endpoints return 503 and the UI hides the
  feature. Matching tries Mongo first and falls back to Upstash Vector (hybrid dense + sparse
  index, one namespace per tenant named `tenant-<id>`, rebuilt by `npm run reindex:vectors`);
  the index is optional when Vector is not configured. Existing `requireTenant` + `storeIds`
  scoping applies, the endpoint is rate-limited with a monthly per-tenant atomic cap
  (`AI_ORDER_DRAFT_MONTHLY_LIMIT` = 500, released on failure), and parses are audited
  (`ai_order_capture`, `ai_settings_changed`). The output is only a draft: AI never issues an
  invoice, and the existing issue endpoint still revalidates stock, credit and pricing. Photos
  are not stored server-side; confirmed drafts feed per-tenant product aliases and duplicate
  customer/product suggestions.
- **Consequences:** Any real AI provider must be added as a sub-processor in `/privacy` and
  `PRIVACY.md` before production use. Live AI extraction requires provider credit; photo/voice
  paths are covered by fakes/unit tests until then. Tooling such as Upstash Box was not adopted
  because the Render server plus QStash/Workflow cover the phases.

## AI cost guards: cap output and cache repeat parses — 2026-12-23

- **Context:** A copied WhatsApp message can be parsed repeatedly, and an unbounded completion
  makes a single extraction expensive relative to a ₦5,000/month plan.
- **Decision:** Every chat completion sends `max_tokens: 800`; successful text extraction is
  cached in Redis for 24 hours under a tenant-scoped key derived from the normalized text, while
  transcription and failed parses are never cached. Extraction failures release the monthly
  usage claim, and the provider test passes an explicit empty `AI_TRANSCRIPTION_MODEL` so
  ambient `.env` values cannot leak into tests.
- **Consequences:** If the extraction prompt or contract changes, the cache-key material must be
  revisited so stale extractions are not served; cached responses still mark the parse as
  audited but avoid another provider call.

## Proprietary license and private security process — 2026-12-23

- **Context:** Ownashop is preparing for public use and the repository is publicly visible;
  it needs explicit usage terms, vulnerability reporting and contribution rules, plus branch
  protection on `main`.
- **Decision:** The code is proprietary (`LICENSE`, all rights reserved; package manifests point
  at it with `SEE LICENSE IN LICENSE` and the server package stays private). `SECURITY.md`
  directs reports to `support@ownashop.com` or GitHub private vulnerability reporting, with a
  3-business-day acknowledgement target and a 30-day fix target plus safe harbour.
  `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md` and `.github/CODEOWNERS` (`* @ceenobi`) define
  contribution ownership. `main` is protected by a ruleset requiring a PR and green CI
  (server typecheck/tests, client lint/build/e2e, CodeQL, GitGuardian, Vercel preview), with
  Dependabot alerts/updates, secret scanning + push protection and CodeQL default setup enabled.
- **Consequences:** Do not assume open-source reuse rights; add a dedicated `security@` mailbox
  later if desired. Land every change through a feature branch + PR and wait for CI before
  squash-merging on owner confirmation.

## Rate-limit identity trusts only the nearest proxy hop — 2026-12-22

- **Context:** Anonymous rate limiting keyed on `cf-connecting-ip` / `true-client-ip`.
  Those headers are trustworthy only when the request actually passed through that
  edge; on a direct Render deployment a client can send and rotate them, so the
  limiter could be bypassed at will and audit rows could record forged addresses.
- **Decision:** Use `req.ip` (already the rightmost forwarded hop under
  `trust proxy 1`) for Express requests, and the rightmost `x-forwarded-for` entry
  when only Fetch-style headers exist. Vendor edge headers are ignored.
- **Consequences:** If the API is ever put behind Cloudflare, per-IP buckets would
  collapse to the edge address until a deliberate deployment switch re-enables
  reading `cf-connecting-ip`. That is the safe default, not a regression.

## Tenant deletion covers every tenant-scoped collection — 2026-12-22

- **Context:** An audit found `deleteTenantData` still missed `suppliers` and
  `purchase-orders` (added after the previous sweep), so deleting a business left
  supplier names, phones, emails and order history behind while `/privacy`
  promised immediate deletion. Queued email addressed to a trader's customers
  also survived because the queue had no tenant field.
- **Decision:** Both collections are deleted with the tenant and included in the
  account export; the email queue stores an optional `tenantId` (set by every
  tenant-scoped sender) and deletion removes rows by tenant as well as by
  member/invite address.
- **Consequences:** Any new tenant-scoped collection must be added to
  `deleteTenantData`, the export, and the `tenantScoped` list in
  `account-deletion.integration.test.ts` in the same change.

## Global search scope — 2026-12-22

- **Context:** Every list page had its own search, but finding "Chinedu's invoice"
  meant several navigations, especially on a phone. Full search infrastructure was
  overkill for a catalogue in the hundreds.
- **Decision:** v1 is a "jump to" palette (approved scope b): customers by
  name/phone, products by name, invoices by number, and sidebar pages, with
  Cmd/Ctrl+K on desktop and an icon on mobile. It reuses the existing scoped list
  endpoints (no new API), keeps previous results visible while the next search
  loads, and darkens no new patterns: pages come from `sideBarLinks` so the
  palette cannot drift from the sidebar.
- **Consequences:** Location scope is enforced by the API, so a scoped member
  only searches their own locations. A dedicated `/v1/search` endpoint is only
  worth adding if the three list calls become slow; the products list scans the
  catalogue for its summary, so that is the first place to look.

## Transactional email visual language — 2026-12-22

- **Context:** Every email came from one stock blue (`#1769e0`) Arial layout that predated the
  Ink & Lime identity, and two email sources were unstyled `<p>` fragments: Better Auth's OTP
  emails and the daily low-stock alert. Customer-facing invoices also carried the
  account-security footer note meant for auth mail.
- **Decision:** All email HTML is rendered by `server/src/libs/email-templates.ts` in the app's
  Ink & Lime theme: off-white canvas, white sheet, ink letterhead with a lime mark and a lime
  edge, Urbanist/Inter stacks with system fallbacks, ink pill buttons, a lime code slip, a warm
  bank-transfer box, and a ledger block for money with the decisive figure last. `baseLayout`
  takes one options object, so a template names what it passes. `oneTimeCodeTemplate` covers
  Better Auth OTP mail (`config/auth.ts`) and `lowStockAlertTemplate` wraps the shared facts from
  `lowStockAlertLines` (`libs/low-stock-alert.ts`) for the owner alert cron. Customer-facing
  templates pass `note: null` to drop the account-security note.
- **Consequences:** Email cannot load the app's tokens or fonts, so `email-templates.ts`
  mirrors the palette and stacks literally - update both when a brand colour moves (recorded in
  `DESIGN.md`). New email markup belongs in `email-templates.ts`, not inline at the call site.
  Previews are plain HTML: render them in a browser at 390px and 1280px before shipping.

## Store-scoped team access — 2026-12-22

- **Context:** A trader can own several locations, but team roles were business-wide: a staff
  member hired for one shop could read and write every other location's stock, invoices,
  payments and reports. Assigning people per location had to be enforced server-side, not just
  hidden in the UI.
- **Decision:** `member` and `invitation` rows carry `storeIds` (ObjectId array). `requireTenant`
  resolves `req.tenant.storeIds` on every request: `null` for the owner (unrestricted), the
  assigned ids for everyone else, and every active location for legacy non-owner rows until
  `npm run migrate:member-store-scope` pins them. Services receive a `StoreScope` and filter
  lists (`scopeStoreFilter`), check explicit ids (`isStoreInScope` → 403), and treat scoped
  resource ids as not found (404). Cache keys include the scope. Product defaults confirmed with
  the owner: multi-location per person; shared customer directory and product catalogue with
  scoped balances/stock; scoped managers invite/manage staff only inside their locations; only
  the owner invites managers or changes assignments; staff do stock work but cannot edit prices
  or costs. Location create/archive/restore/delete/set-default are owner-only; managers edit
  assigned location details. Customer delete and statement-link rotation stay owner (or
  unrestricted manager) because statement links are business-wide. Transfers need both ends in
  scope to create, the source to dispatch/cancel, and the destination to receive. Notifications
  and audit rows gain an optional `storeId`; scoped members only see rows tagged with their
  locations (tenant-wide rows stay owner/unrestricted-manager only).
- **Consequences:** The whole feature ships in one PR because partial enforcement leaks. Every
  new endpoint touching location data must take the scope or it defaults to unrestricted
  (`StoreScope = null`), so service signatures default to `null` and callers must pass
  `tenant.storeIds` deliberately. Product/customer/invite/tenant audits stay tenant-wide by
  design. A location cannot be archived or deleted while members or pending invites reference
  it. The client hides controls it cannot use, but the server is the enforcement point; it also
  receives `storeIds` on `/v1/auth/me` for that purpose.

## Offline capture polish and local query network mode — 2026-12-21

- **Context:** Offline e2e review found failed queued payments only said "Could not send" with
  no retry/discard, saved invoices discarded instantly, and — while adding e2e — that TanStack
  Query paused local IndexedDB reads while offline (`networkMode` defaults to `online`), so the
  catalogue/outbox could stay empty with no connection. Saving from the invoice form also left a
  cached outbox query stale for 30s. At the same time, the discard action needed a confirmation.
- **Decision:** Queries that read device storage (`offline-catalogue`, `offline-outbox`) use
  `networkMode: "always"`; outbox reads have `staleTime: 0` and `useQueueInvoice` invalidates the
  outbox so the saved list shows immediately. Queued payments rejected with 4xx show their
  server `lastError` plus explicit Try again (dispatch offline sync, same idempotency key) and
  Discard; 0/401/408/429/5xx stop the sync and stay pending. Both saved-invoice and saved-payment
  discard ask for confirmation. Playwright smoke covers offline invoice capture/sync, stock
  conflict resolve, and discard confirmation; e2e seed tops stock up to 50 for repeat runs.
- **Consequences:** Any future query reading IndexedDB/localStorage must set
  `networkMode: "always"` or it will silently pause offline. Offline invoice e2e specs open the
  form from the invoices list while online so the lazy list route chunk is loaded before the
  browser goes offline in dev. Transient payment failures still retry automatically; rejected
  ones remain visible until the trader discards them.

## Money writes run in MongoDB transactions — 2026-12-16

- **Context:** Payments, refunds, chargebacks and subscription activation each updated several
  documents (payment, invoices, customer credit, tenant counters, subscription, user) with no
  transaction. The claim lease protected against duplicate webhook deliveries but could not roll
  back a half-applied payment after a crash or retry.
- **Decision:** `server/src/libs/transaction.ts` provides `runInTransaction` and `txOptions`.
  Record manual/offline payments, Paystack invoice webhooks, refunds, lost chargebacks and
  subscription activation run their document writes inside one transaction; allocations read
  fresh documents inside the session and return reminder workflow ids to cancel after commit.
  Emails, notifications, audit rows, analytics, cache bumps and QStash calls run only after the
  transaction commits. Subscription activation retries on duplicate-key races up to three times.
  Partial refunds pass the already-reversed amount to `reversePaymentAcrossInvoices` so repeated
  refunds consume allocations in order instead of reopening the same invoice twice.
- **Consequences:** Production Atlas and CI (single-node replica set) get real atomicity; a local
  standalone `mongod` falls back to running the work without transactions and logs one warning so
  local dev keeps working. Any new multi-document money write must use this helper, read with the
  session, and keep external side effects outside the callback (MongoDB may retry it on transient
  conflicts). Integration tests cover commit, rollback, write-conflict retries, concurrent
  idempotent payments/refunds/webhooks and cross-connection change streams.

## Trader payments settle via Paystack subaccounts — 2026-12-14

- **Context:** Invoice payments were collected into Ownashop's own Paystack
  account with no settlement path to the trader, while the public bill also
  showed the trader's bank details for direct transfer.
- **Decision:** Marketplace model with Paystack subaccounts (option A) plus
  direct bank transfer as the fallback (option C). The trader's bank account,
  already verified through Paystack, becomes a subaccount stored on the tenant.
  Invoice checkouts pass `subaccount` with `bearer: "subaccount"`, so the
  trader's share settles straight to their bank and Ownashop never holds
  customer money. The platform `percentage_charge` is 0 for now because
  subscriptions fund the product; the trader bears Paystack fees. The Paystack
  button is hidden when a trader has no subaccount.
- **Consequences:** Changing the bank account refreshes the subaccount. If
  subaccount creation fails the bank account is still saved for transfers but
  online payments stay off. Existing payout accounts need a one-time re-save
  (or a backfill) to get a subaccount. Chargebacks, receipts/merchant of
  record, refunds, and the regulatory posture still need policy and legal
  review.

## Removing a team member keeps their session — 2026-12-14

- **Context:** Removal deleted every session of the member, so their open tab
  only saw a 401 and rendered a generic error instead of the intended
  `/access-removed` screen (the smoke test expected a 403).
- **Decision:** Keep the session on removal. The member row becomes `removed`;
  `requireTenant` answers 403 for every tenant route, `/auth/me` reports
  `membershipStatus: "removed"`, and the client redirects to
  `/access-removed`, where the user can sign out.
- **Consequences:** Access to the business ends immediately through the
  membership check, not through session deletion. The removed member can still
  use account-level endpoints (logout, own account export/delete), the same as
  any signed-in user without a tenant. If a hard revocation is ever needed,
  delete the sessions after the client has shown the removed state.

## Onboarding drafts persist as the user types — 2026-12-14

- **Context:** Onboarding only saved the draft on step submit/back, so a reload
  lost partially typed step 1/2 values. Separately, the success page cleared
  storage while the layout kept an in-memory snapshot that could re-save it.
- **Decision:** Step forms report every react-hook-form change through
  `onDraftChange`; the layout merges it into the draft and the existing effect
  writes progress synchronously (no debounce: the payload is small and
  reliability beats throttling). The success page clears through
  `resetOnboarding` from the outlet context, which also nulls the layout's
  saved snapshot and blocks further writes. Saved drafts are stamped with the
  owner's user id and expire after 30 days; the layout reads the session from
  the `requireAuth` cache, so another account on the same browser never
  resumes someone else's draft.
- **Consequences:** Unsaved input now survives reloads and "Finish later".
  Future step forms must accept `onDraftChange` to resume. Any new code that
  clears progress while the onboarding layout is mounted should use
  `resetOnboarding`, not `clearOnboardingProgress` directly. Retention is
  enforced lazily on read (client-only storage), so a draft lingers until the
  browser next opens `/onboarding`; expiry is checked before the owner check,
  so foreign expired drafts are purged too.

## Workflow orchestration with Upstash Workflow — 2026-12-10

- **Context:** The server had a durable email queue but no way to run multi-day
  sequences (trial reminders, dunning, invoice follow-ups) without a cron
  sweep. Upstash Redis/Workflow are now available in the account.
- **Decision:** Keep the MongoDB email queue as the delivery mechanism. Use
  `@upstash/workflow` (QStash) only for durable sequences: trial lifecycle
  (remind 2 days before, close at end), payment-failure dunning (days 1/3/5
  while `past_due`), and invoice reminders (days 3/7 while open). Runs are
  singletons per entity (`trial-<tenantId>`, `dunning-<subscriptionId>`,
  `invoice-reminder-<invoiceId>`); returned run ids are stored on
  `Subscription`/`Invoice` so a successful payment cancels them. Endpoints live
  at `/workflows` and are gated on configuration.
- **Consequences:** Production needs `QSTASH_TOKEN`,
  `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`, and
  `PUBLIC_API_URL`; `QSTASH_DEV=true` enables local runs with no credentials.
  Every workflow step must be idempotent and re-read the database. The old cron
  endpoints stay for schedules that don't need Workflow.

## Custom type tokens must be registered with `cn` — 2026-12-14

- **Context:** Green CTA buttons rendered dark text on green in light mode. The cause was `cn` (tailwind-merge-compatible): `text-body` is not a known font size, so it was classified as a text *color* and silently dropped `text-primary-foreground` from the Button variant.
- **Decision:** `client/src/lib/utils.ts` now creates `cn` with `createCn` from `cn/config`, extending the `font-size` class group with `micro`, `caption`, `body`, `body-lg`, `title`, `heading`, `display`, and `display-lg`. Every file imports `cn` from `@/lib/utils` (no direct `"cn"` imports). Green CTAs also pass `text-white` explicitly so they stay white in dark mode.
- **Consequences:** Any new custom `text-*` utility must be added to that list or it will merge as a color. Keep importing `cn` from `@/lib/utils` so the configuration applies everywhere.

## Invoice receipts are best-effort side effects — 2026-12-10

- **Context:** Payments were recorded server-side, but the customer got no
  proof by email and the public bill page showed no payment history.
- **Decision:** Queue a receipt email on every successful payment (Paystack
  webhook or manual/cash record) when the customer snapshot has an email, and
  show the last successful payment as a printable receipt on `/pay/:token`.
  Receipt delivery is best-effort: failures are logged and never roll back the
  recorded payment. The email reuses the public invoice link (derived token),
  not a new credential.
- **Consequences:** Customers without an email still get the printable page.
  A failed receipt is only visible in logs, so support may need to resend it
  from the invoice detail. The receipt carries the fresh balance, not the
  balance snapshot from when the payment began.

## Typography pairing — 2026-12-10

- **Context:** The client used Inter Variable for every text style; the design
  system already had a separate `--font-heading` token that just aliased it.
- **Decision:** Keep Inter Variable for body, forms, tables, and numbers, and
  use Plus Jakarta Sans Variable for `h1`–`h3` and card/dialog titles via
  `--font-heading`. Both are self-hosted with Fontsource in
  `client/src/index.css`; no runtime font request.
- **Consequences:** Headings get a warmer, slightly rounded voice that matches
  the app's rounded surfaces and green/cream palette, while dense inventory data
  stays on the more legible Inter. Switching the whole app to one family is a
  one-line `--font-sans` change. Documented in `DESIGN.md`.
- **Update (2026-12-13):** The heading face is now **Bricolage Grotesque
  Variable**; Plus Jakarta Sans was removed. Inter remains for body, forms,
  tables, and numbers. This supersedes the pairing above; the reasoning is the
  same (warmth + legibility) with a more distinctive heading voice.

## Stock transfer tracking — 2026-12-09

- **Context:** Transfers only had a status and two buttons; there was no
  history, ETA, reference, cancel, or discrepancy handling, and stock updates
  could silently no-op.
- **Decision:** Transfers get a per-tenant `TRF-####` reference, an embedded
  event timeline (requested/dispatched/received/cancelled with actor and note),
  a manual ETA and optional courier details at dispatch, and a single receive
  step that records arrived/damaged/missing counts. Damaged units credit the
  destination's damaged stock; missing units are recorded on the transfer only.
  The destination is the intended confirmer, but any tenant member can act in
  v1 because there is no per-store permission model. Cancel is allowed only
  before dispatch. Multi-step partial receiving is deferred.
- **Consequences:** `cancelled` joins the status enum. The stock adjust helper
  now reports failure honestly and heals legacy rows missing `condition`;
  `npm run migrate:stock-conditions` backfills existing databases. In-transit
  stock is deducted at dispatch, so a lost delivery shows up as a missing-count
  record rather than lingering stock.

## Customer flow Phase 1 — 2026-12-09

- **Context:** `PRD.md` describes trader customer records, bills, and a no-login
  customer payment page; none of it existed in the server.
- **Decision:** Add tenant-scoped `Customer`, `Invoice`, and `Payment` models.
  The server owns all pricing (customer profile → quantity break → optional
  negotiated override) and totals. Stock is deducted from the issuing location
  once at invoice issue (`stockAppliedAt`), and payments settle money only.
  Invoices carry an optional carried previous balance. Payments allocate to the
  oldest open invoice first and the surplus becomes customer credit. Credit
  limits block invoices unless an owner overrides with a reason. The public
  bill page is server-rendered by Express at `/pay/:token`; the token is
  HMAC-derived per invoice + version and only its hash is stored. Paystack
  checkout (card/transfer) is initialized from that page and confirmed by the
  existing signed webhook. Per-product reorder points override store thresholds.
- **Consequences:** The React app is not shipped to customers; the public page
  is small HTML. Dynamic per-bill virtual account numbers still need provider
  support. `PUBLIC_API_URL` controls shared link origins. New collections and
  indexes need the deployment index step (production `autoIndex` is off).

## Default location — 2026-12-09

- **Context:** The "Main" location was the oldest store by array position and
  could not be changed.
- **Decision:** Add a persisted `isDefault` flag to stores. It is per business,
  only the owner can set it (`PATCH /v1/stores/:storeId/default`), and it drives
  the Main badge/order, the transfer form's initial source, and stock-input
  ordering. The first store becomes the default; deleting the default promotes
  the oldest remaining store; existing tenants fall back to their oldest store
  until an owner chooses.
- **Consequences:** No migration is required, but the flag is protected by a
  partial unique index on `{ tenantId }` where `isDefault: true`; the service
  clears the old default first and retries once on a duplicate-key race. The
  general store update schema deliberately excludes `isDefault`. Production has
  `autoIndex` off, so the index must be created by the deployment index step.

## Security follow-up — 2026-12-09

- **Context:** The first hardening pass deferred six items that changed auth
  behavior, shared infrastructure, or user-facing data rights.
- **Decision:** Apply bcrypt cost 12 with rehash-on-login; revoke all stored
  sessions after a password reset; move rate-limit counters into a MongoDB
  collection (`ratelimits`, TTL-indexed, atomic upsert); add account
  export/deletion with an `Account` dashboard page; state retention in
  `PRIVACY.md` and purge unverified accounts after 30 days, never-accepted
  invites past expiry, and failed or stuck-`sending` email records older than 30
  days from the existing email cron; document `allowScripts` for
  `bcrypt`/`esbuild` but enforce the allow-list in CI with
  `npm ci --ignore-scripts` plus `npm rebuild bcrypt esbuild`; and make
  registration, resend-OTP, verification, and login-lockout responses generic.
- **Consequences:** Registration no longer creates a session. The user verifies
  the code and is signed in at that point. Owners with active team members
  cannot delete their account until the team is removed. Cloudinary assets from
  a deleted account are swept by the existing upload cron. The rate-limit store
  adds one Mongo round trip per request to `/v1`. Verification emails are capped
  at one per minute per account and "account exists" notices at one per hour. The
  export is role-scoped: removed members get only their own record, staff get no
  team/invite/billing data, and managers get no payments. A stuck `sending` email
  is reclaimed after 10 minutes. Production `autoIndex` is off, so the new user
  and invite indexes need the deployment index step; the rate-limit TTL index is
  created at runtime after the connection opens.

## Security hardening baseline — 2026-12-09

- **Context:** A `security-and-hardening` audit of the API and client found a
  misconfigured proxy setting, unignored env files, leaking 5xx messages, a
  non-crypto OTP, and logged tokens.
- **Decision:** Trust exactly one proxy hop (`app.set("trust proxy", 1)`),
  keep real env files out of git, return generic 5xx messages in production,
  generate OTPs with `crypto.randomInt`, mask token/reference/email/otp query
  values and redact auth headers in logs, authenticate before parsing the
  40 MB upload body, gate localhost CORS origins to non-production, and compare
  the cron secret in constant time.
- **Consequences:** Existing users keep their current bcrypt cost until their
  next password change. Deferred with owner approval: bcrypt cost 12 +
  rehash-on-login, session revocation after password reset, shared-store rate
  limiting, PII deletion/export, and an npm allow-scripts policy. Full report in
  `tasks/security-audit.md`.

## Agent workflow and memory — 2026-12-08

- **Context:** The project needs a repeatable multi-agent workflow instead of
  one long session.
- **Decision:** Functional agents live in `.opencode/agents/`
  (`researcher`, `planner`, `builder`, `reviewer`). Specs and memory live in
  `.agents/`, with `.agents/memory/` canonical. `builder` is usable as a primary
  agent; the other three are subagents. Read-only roles get `shell` set to
  `ask` so they can run commands like `git log` and `npm ls` after approval.
- **Consequences:** `planner` and `reviewer` pin
  `opencode/deepseek-v4.1-flash-free#max` for deeper reasoning; `researcher` and
  `builder` inherit the session model. All available models are currently free
  tier, so change the `model:` line if a stronger one appears.
  `tasks/lessons.md` is retired in favour of `.agents/memory/lessons.md`.

## Tenant-owned subscriptions — 2026-11-23

- **Context:** Subscriptions and payments were per user, but stores, products,
  and team members belong to a business.
- **Decision:** Introduce a `Tenant`; subscriptions and payments belong to the
  tenant. Roles are `owner` / `manager` / `staff`, re-read from MongoDB on each
  scoped request.
- **Consequences:** Existing data needs `npm run migrate:tenants`; legacy
  per-user unique indexes must be dropped first.

## Soft trial expiry — 2026-11-23

- **Context:** The 7-day trial takes no card and must not surprise-charge.
- **Decision:** One trial per tenant; expiry shows a soft prompt only and does
  not block writes. A later payment activates the paid plan and keeps trial
  dates as history.
- **Consequences:** Automatic trial conversion and dunning are still out of
  scope.
- **Update (2026-12-10):** product/inventory writes now pass through
  `requireActiveSubscription` (allowed: `trialing`, `active`, `non_renewing`,
  `past_due`), so an expired trial blocks those writes while reads stay open.
  The soft-prompt-only behavior still holds for the rest of the app.

## Dashboard periods anchored to Lagos time — 2026-12-12

- **Context:** The dashboard needed Today/Week/Month figures. The existing `todayKobo` used the
  server process timezone, and the 7-day chart used UTC days, so a payment at 00:30 Lagos could
  land in the wrong day depending on where the server runs.
- **Decision:** The range summary buckets by a fixed `Africa/Lagos` offset (`LAGOS_OFFSET_MS`,
  no DST in West Africa) and weeks start Monday. Ranges compare with the same elapsed length of
  the previous period. The selected period lives in the URL (`?range=`), not component state.
- **Consequences:** `payment-metrics.ts` is the single place to change when tenants get their own
  timezone. The legacy payments list summary (`todayKobo`) is untouched and still uses the
  process timezone; move it to the Lagos helpers if it ever disagrees with the dashboard.

## Claim lease for provider payments — 2026-12-12

- **Context:** Paystack retries webhooks and can deliver the same event twice concurrently. The
  old handler read the payment, checked `status`, then allocated — two overlapping deliveries
  could both credit the invoice.
- **Decision:** The payment document is the lock. A delivery must atomically move the payment from
  `pending` to claimed (`claimToken`, `claimExpiresAt` +2 minutes) before allocating, and clears
  the lease when it marks the payment `succeeded`. Everything else is a no-op.
- **Consequences:** The lease is a retry window, not a transaction: if a process dies after
  allocating but before marking success, a later delivery can allocate again once the lease
  expires. Preferring a rare double credit over permanently stuck payments is deliberate — a
  `processing` status would trade one for the other. Revisit if a transaction-capable deployment
  (replica set) is guaranteed.
- **Update (2026-12-16):** Deployment is replica-set MongoDB (Atlas, CI). The claim, invoice
  credits and success flip now run inside `runInTransaction`; the lease stays as a second guard
  and is cleared in the same transaction. See the money-transactions entry above.
- **Also:** `todayKobo`/`monthKobo` in the payments list summary moved to the Lagos helpers, so
  "today" means the same thing on every page and host timezone.

## Sales velocity from issued invoices — 2026-12-12

- **Context:** Low-stock alerts used a fixed per-store threshold, so a fast mover could run out
  between two daily checks while a dead product never alerted. The PRD asks for demand-based
  forecasting.
- **Decision (with the owner):** "Sold" means issued, non-void invoice line items — the same event
  that deducts stock — not paid value. No `Sale` collection is added; inventory history already
  answers the question.
- **Rules:** 30-day window; a product's real age caps the window; a rate needs ≥7 days of history
  and ≥3 units, otherwise the estimate is withheld and the threshold still applies. Run-out is
  `floor(stock / perDay)` so warnings arrive early. A location alerts when empty, at/under
  threshold, or when run-out is within its `leadTimeDays` (default 7).
- **Consequences:** Stock that is healthy by count can now alert, which is the point. `leadTimeDays`
  is per store, so a market stall and a warehouse can differ. Suggested transfers can reuse the
  same per-location velocity without new data.

## Rebalance hints are advisory and velocity-based — 2026-12-12

- **Context:** Stock could sit in a warehouse while a shop ran out, and the app only knew each
  location's threshold.
- **Decision:** `GET /v1/transfers/suggestions` pairs a location that will run out inside its
  lead time with a location holding spare stock above its threshold, sized to cover the lead
  time. Nothing moves automatically; the client prefills the move-stock form for the owner.
  The picking rules are the pure `planRebalance` in `libs/sales-velocity.ts`.
- **Consequences:** A source keeps its threshold in reserve and never promises the same units to
  two destinations. Location performance (`GET /v1/stores/:storeId/performance`) shares the same
  velocity code, so the product page, the location page, the alerts, and the hints always agree.

## Loader policy: detail prefetch, list skeletons — 2026-12-12

- **Context:** React Router data mode runs a static route loader in parallel with the lazy route
  chunk (`Promise.all([runHandler, lazyHandlerPromise, lazyRoutePromise])`), but a loader also
  blocks the navigation until it settles.
- **Decision:** Detail routes preload their page query in a loader (page time becomes
  `max(chunk, request)`, no skeleton flash). List routes keep component-level TanStack Query so a
  skeleton paints immediately. Loader failures are swallowed; pages own their error states.
- **Consequences:** Adding a loader to a list page would make the app feel slower, not faster.
  If a detail page ever grows expensive secondary queries, keep only the page-defining one in
  the loader.

## Unknown URLs get a catch-all, errors keep the boundary — 2026-12-12

- **Context:** An unmatched URL made the router throw a 404 route error, so the error boundary
  rendered "404 / Not Found / Error: No route matches URL", which looks like a crash and leaks an
  internal message.
- **Decision:** Add `*` routes (root and inside `/dashboard`) rendering a friendly NotFound page,
  with `noindex` since an SPA answers 200 for every path. Keep the ErrorBoundary for thrown
  errors. Production static hosting must rewrite unknown paths to `index.html` for this to run.
- **Consequences:** The two mechanisms now have distinct jobs; don't delete the boundary because
  the catch-all exists.

## Role capabilities live in context, not a page — 2026-12-12

- **Context:** The owner asked whether the owner/manager/staff matrix needed its own client page.
- **Decision:** No dedicated page. A compact collapsible summary sits on `/team` (where the
  question arises), and hidden controls keep their contextual hints ("Ask the business owner").
  The server's `requireTenantRole` checks remain the only source of truth.
- **Consequences:** The copy is explanatory only and may lag the server; never enforce anything in
  the client based on it.

## Help page contact and legal links — 2026-12-12

- **Context:** The Figma Help page has WhatsApp and phone cards with placeholder numbers, and
  Terms/Privacy links, but the app has no support line and no legal pages.
- **Decision (with the owner):** Ship email-only support using `SUPPORT_EMAIL`
  (`lib/constants.ts`, currently the account email), keep the second card as practical guidance,
  and link Privacy (`/privacy`, from `PRIVACY.md`) while deferring Terms until legal copy exists.
- **Consequences:** Do not add WhatsApp/phone cards until a real support number exists; filling
  the constants is a one-line change. The privacy page is a product policy, not legal advice.
- **Update (2026-12-12):** the owner supplied a support phone, so a "Call us" card
  (`tel:+2348090909090`) was added next to email. WhatsApp stays out until the number is
  confirmed to be on WhatsApp.

## Auth runs on Better Auth, contract preserved — 2026-12-12

- **Context:** Pre-launch, the owner wanted Better Auth as the auth foundation. The app's whole
  server depends on `req.session.userId` and `req.tenant`, and the client on `/v1/auth/*`.
- **Decision:** Adopt Better Auth fully (user/account/session/verification + organization plugin)
  while keeping the `/v1/auth` HTTP contract; controllers call Better Auth APIs. `Tenant` stays
  the business profile with the same `_id` as `organization`; `member` is the source of truth for
  roles. Existing bcrypt hashes are kept via custom hash/verify. ObjectIds are preserved so every
  foreign key stays valid. The client needed no changes.
- **Consequences:** Remove the legacy collections after a soak. Better Auth's `/api/auth`
  endpoints are also exposed; the owner role is deliberately denied organization update/delete so
  business deletion still goes through OjaHub's own flow. No per-account lockout anymore.

## Legacy auth collections removed at infancy — 2026-12-12

- **Context:** The owner is the only user and is still testing, so a rollback to the old auth is
  not worth carrying dead collections and models.
- **Decision:** Export the legacy `users`, `tenantinvites`, and express-session `sessions`
  collections (Extended JSON, temp folder because they hold password hashes), then drop them.
  Delete the legacy Mongoose models, the one-time migration scripts, and `migrate:tenants`.
- **Consequences:** There is no code-level rollback to express-session anymore; recovery would be
  a restore of the exported JSON. `tenants`, subscriptions, and business data remain live.

## Google sign-in goes through Better Auth's native handler — 2026-12-12

- **Context:** The owner wanted Google login. The app's own `/v1/auth` endpoints are wrappers,
  but OAuth needs browser redirects and state cookies.
- **Decision:** Use Better Auth's `/api/auth` handler for the OAuth flow (client
  `authClient.signIn.social`), keep the app endpoints for everything else, and expose
  `GET /v1/auth/providers` so the UI only offers providers that have credentials. A first Google
  sign-in gets its workspace from an `account.create.after` hook.
- **Consequences:** `/api/auth` must be reachable from the client in every environment (dev uses
  the Vite proxy). Google credentials are owner-supplied; the UI stays hidden without them.

## Notifications are derived from state, badges from notifications — 2026-12-12

- **Context:** The sidebar/drawer needed badges for outstanding work, and the bell was a
  placeholder. A stored notification feed would need producers, read state, and retention.
- **Decision:** One derived source: `GET /v1/notifications` computes actionable items from
  stock, transfers, overdue invoices, and billing. Badges are counts of those items mapped to
  nav destinations; the bell lists the same items. No unread state, no stored events.
- **Consequences:** Badges match reality and vanish when the work is done. A persisted inbox
  was later added on top (see below) for history and unread state.

## Persisted inbox alongside derived badges (same day)

- **Context:** The owner wanted real notifications, not just badges. The derived list alone has no
  history and no unread state.
- **Decision:** Keep the derived list for badges, and add a stored `notifications` collection:
  tenant-scoped rows with a per-user `readBy` array, produced by invoice payments and accepted
  invitations. The bell dialog shows both "Needs attention" (derived) and "Recent" (stored).
- **Consequences:** No per-user row fan-out and no notification preferences yet. Producers are
  best-effort, so a missed notification never breaks the underlying action. Retention is 90 days.
- **Update:** producers now also cover transfer dispatch/receipt/cancellation and subscription
  payment success/failure. Each is guarded by the same idempotent state transition as the
  underlying action, so webhook retries cannot duplicate a notification.

## Notification gaps closed with per-user state and audience

- **Context:** The first inbox had no pagination UI, no dedupe key, no per-user dismissal or mute,
  no owner-only visibility, and no automated tests.
- **Decision:** Add `audience` (`all`/`owner`), `dedupeKey` (partial unique index),
  `dismissedBy`, and per-user mute preferences; poll every 60s rather than build realtime; add a
  `/cron-notifications` job for overdue-invoice and weekly low-stock history.
- **Consequences:** Billing notifications are owner-only, matching who can manage billing.
  History for continuous states depends on the cron being scheduled. Realtime remains polling
  until there is a concrete need for push.

## SSE over MongoDB change streams for live notifications

- **Context:** Polling every 60s was the only way the bell learned about changes. Upstash's REST
  client cannot subscribe to pub/sub, and an in-process emitter breaks with more than one server.
- **Decision:** One MongoDB change stream per server process (Atlas is a replica set) fans out
  content-free SSE events to local subscribers. The client invalidates its notification queries
  and refetches through the normal filtered endpoints. Polling stays as a fallback.
- **Consequences:** SSE requires a long-running host, so it rules serverless functions in or out
  for that feature. Events carry no business content by design. The stream re-checks the session
  and membership every 5 minutes so a removed member cannot keep receiving.
- **Verified (2026-12-16):** The change-stream fan-out is already multi-instance safe: each API
  process watches `notifications` and receives inserts written by any other instance. The only
  instance-local piece was the unused `revokeTenantStreams` helper, which was removed. An
  integration test writes from a separate MongoDB connection and asserts the local subscriber is
  notified while another tenant's subscriber is not.

## Rate limits scale with the environment

- **Context:** 100 requests per 15 minutes for `/v1` throttled normal SPA use; because the limiter
  runs before session resolution, every tab and device behind one IP shared it.
- **Decision:** Keep the limiter but raise production ceilings (600 global, 20 auth) and use much
  higher values in development. Uploads keep their tight production limit.
- **Consequences:** Limits are still per IP, not per user, until the limiter moves after session
  resolution. Development no longer hides real 429 behavior since the same code path runs.
- **Update (2026-12-13):** the global limiter now runs after `attachAuthSession`, so the key is
  the user id for signed-in traffic and the IP only for anonymous requests. `verifySession`
  reuses the resolved session instead of querying Better Auth twice.

## Profit analytics from the cost snapshot

- **Context:** Invoice lines now store the cost at issue time, so profit can be reported without
  guessing from today's product cost.
- **Decision:** A dedicated owner/manager report at `GET /v1/reports/profit` groups by product and
  customer over the shared Lagos range windows. Uncosted lines stay in revenue but are excluded
  from margin instead of being treated as pure profit.
- **Consequences:** Profit is per issued invoice, not per collected payment; a partial payment
  does not reduce reported profit. If cash-basis profit is needed later, weight lines by
  amountPaid/total. Receivables aging and CSV export remain separate follow-ups.

## Analytics is opt-in, named events only

- **Context:** The owner wanted app-usage tracking without compromising customer data.
- **Decision:** PostHog for funnel events (client + server for money events) and Sentry for
  errors, both disabled unless keys are configured and never active in development.
  Autocapture, session recording, and replay are off; identify is the internal user id plus
  role; server events carry ids and amounts only. Error reports strip cookies, headers, and
  bodies. Privacy docs were updated in the same change.
- **Consequences:** Replay or richer properties would require a privacy review and masking
  first. Analytics data lives in the PostHog/Sentry projects, so retention there is a project
  setting, not a database cleanup job.

## 2FA and session management through Better Auth

- **Context:** The account page had no profile editing, no session revocation, and no second factor.
- **Decision:** Use the Better Auth `twoFactor` plugin (TOTP) and its session APIs instead of
  custom code; expose them through `/v1/auth` so the client contract stays consistent. Session
  tokens never leave the server (revocation looks up the token by session id).
- **Consequences:** 2FA is optional and TOTP-only (no SMS, no passkeys yet). Login must handle
  `twoFactorRedirect` before the app session exists. Enabling 2FA on a live owner account should
  be done by the owner with their authenticator, not by an agent.

## Deployment shape: Render API, Vercel client, shared Atlas

- **Decision:** Long-running Express on Render (needed for SSE, cron endpoints, Paystack
  webhooks and Better Auth's raw-body handler), the SPA on Vercel, MongoDB on Atlas.
- **Domain rule:** prefer subdomains of one domain (Lax cookie works). Cross-site origins
  require SameSite=None and can still fail in Safari, so they are a last resort.
- **Consequences:** `VITE_*` values are build-time; cron endpoints must be scheduled externally
  (QStash schedules or Render cron jobs) with the `x-cron-secret` header.

- **Update (2026-12-13):** the owner will use the free plans with no custom domain
  (client `ownashop.vercel.app`, API `onrender.com`), so production cookies are
  `SameSite=None; Secure`. Safari may still block third-party cookies; a custom domain later
  removes that risk.
- **Update (2026-12-26):** the deployed API (`ownashop-api`) reads `ownashop-prod`,
  which currently has 0 users and 0 tenants, while `server/.env` and local development use
  `ojahub`, which holds the test staff account `super-test@example.com` and test tenant
  E2E Textiles. The production auth endpoint is live, but staff login with that account
  returns a generic 401 because Better Auth cannot find the user in `ownashop-prod`.
  Treat `ojahub` as local/dev data, not as the deployed database; before any live smoke or
  migration, verify which database the deployed service writes to (for example via its
  logs and audit rows) instead of assuming it matches `server/.env`.

## Chargebacks: trader owns the dispute, Ownashop keeps the books

- **Context:** Invoice payments settle into the trader's Paystack subaccount, so a chargeback
  debits the trader, not Ownashop. Nothing in the code handled `charge.dispute.*`, so a lost
  dispute left an invoice reading "paid" after the money had gone back.
- **Decision:** The trader is merchant of record for their sales and absorbs the Paystack
  dispute fee. Ownashop records the dispute on the payment, emails the trader the bank's
  deadline, reopens the paid invoice when the dispute is lost, and pauses *online* payments
  after 2 lost chargebacks in a rolling 90 days (owner decision, 2026-12-15). Bank transfer on
  their invoices keeps working so customers are never stranded.
- **Loss signal:** `transaction.status === "reversed"` is authoritative; `resolution` is only
  used as a fallback (`merchant-accepted` / `auto-accepted`). Paystack's own resolution values
  are `merchant-accepted | declined`, so never treat "declined" as a loss by itself.
- **Reversal:** payments record `allocations` (invoiceId + amount) at the moment they are
  applied, so a chargeback reverses exactly the invoices the money reached instead of guessing.
  Money that landed in customer credit is taken back off the credit balance.
- **Consequences:** A replayed `create`/`remind` webhook cannot walk a resolved dispute back or
  reverse twice (the lost transition is an atomic `$ne: "lost"` claim). Pausing is a tenant
  flag, not a deleted subaccount, so it is reversible by support.

## Refunds are recorded, never triggered

- **Context:** Chargebacks handled money taken back by a bank, but there was no way to record a
  refund the trader chose to make, so the invoice kept reading "paid" after the trader sent money
  back and the revenue figure stayed inflated.
- **Decision:** A refund is something the trader already did outside Ownashop (bank app, cash, or
  the Paystack dashboard); `POST /v1/payments/:id/refunds` records it. `refunds[]` is the audit
  trail and `refundedKobo` is the running total. Payment revenue aggregates now subtract
  `refundedKobo`, so the dashboard reports money actually kept.
- **Ownership:** owner/manager only. The amount is claimed with an atomic `$expr` guard against
  `amountKobo`, so two concurrent requests can never refund more than the payment collected.
- **Reversal:** refunds and chargebacks share `reversePaymentAcrossInvoices`, which reopens exactly
  the invoices the payment's recorded allocations reached.
- **Not behind `requireActiveSubscription`:** correcting the ledger must stay possible when the
  trader's own subscription has lapsed, otherwise the books stay wrong while they are unpaid. The
  lost-chargeback webhook path already behaves this way.
- **Consequences:** A fully refunded payment keeps `status: "succeeded"` with `refundableKobo: 0`
  rather than a new `refunded` status, so no historical filter or metric had to change. If a
  distinct status is wanted later, it is a migration plus a filter/analytics change.

## The seller on a customer's bill is the trader, never Ownashop

- **Context:** Chargebacks and refunds made it concrete that a customer's contract is with the
  trader. The bill and receipt carried "Powered by Ownashop" as the only ownership signal, which
  is the wrong way round for a dispute or a consumer complaint.
- **Decision:** The bill footer reads "Billed by <business> · Powered by Ownashop" and the receipt
  footer "<business> · Billed via Ownashop". `invoice-page.test.ts` locks the bill wording in,
  because it is a legal position copied from `tasks/legal-brief.md`, not styling.
- **Money is unchanged:** Paystack settles to the trader's subaccount with `bearer: "subaccount"`
  and platform `percentage_charge` 0, so no sale revenue reaches Ownashop. That is the factual
  basis for "software only" in the brief.
- **Consequences:** Any future co-branding or "Ownashop market" framing has to revisit the brief
  first. Do not add Ownashop as the seller in either template.

## Customer records are disclosed as trader-controlled data

- **Context:** Ownashop stores the trader's customers (name, phone, optional email, notes, credit)
  but `PRIVACY.md` and `/privacy` only described account and business data.
- **Decision:** Both now say the trader decides what to enter and is responsible for telling their
  customers; Ownashop only stores it and never contacts or markets to them.
- **Consequences:** The controller/processor split, DPA, sub-processor list, and retention on
  account deletion are still open and tracked in `tasks/legal-brief.md` §4. Do not publish
  `/terms` before those are answered.

## Legal position recorded (owner answers, 2026-12-15)

- **Entity:** only the trading name "Ownashop" exists; CAC registration is in progress. Terms name
  the operator and leave a marked slot for the registered entity and number. Nothing legal is
  published until that slot is filled — a business name is not a separate legal person.
- **Address:** 1 Awoyokun Street, Onipanu, Lagos is the service-of-notices and privacy address.
  Published in `/privacy` and `PRIVACY.md`.
- **Governing law:** recommendation only — Nigerian law, exclusive Lagos State courts, with a
  mandatory 30-day negotiation step before proceedings. Arbitration (AMA 2023) is the alternative
  if disputes should stay private; it costs more than a small subscription claim is worth.
- **Prohibited goods:** driven by statute, not taste. NDLEA Act s.11 (narcotics), NAFDAC Act
  (unregistered/prescription products), National Tobacco Control Act 2015 s.13(4) — which bans
  selling tobacco through the internet outright, so tobacco is prohibited rather than restricted —
  plus the customs prohibition list and Paystack's Acceptable Use Policy.
- **Data requests:** one published address (`support@ownashop.com` for now), 30-day internal
  target, request log, and two separate flows: account holders self-serve, a trader's customer is
  redirected to the trader and never given records without the trader's instruction.
- **NDPC registration:** the 200-data-subjects-in-six-months test means registration is likely
  already required. Not started; tracked as an owner task.
- **Consequences:** the Terms draft in `tasks/legal-drafts.md` is written against these answers and
  must not be published while the refund choice (§6.1) and the entity slot are open.

## Legal decisions locked (owner, 2026-12-15, second round)

- **Refunds on Ownashop subscriptions: discretionary with a published floor.** Always refund: duplicate
  charge, charge after cancellation, 7+ days unavailable in a paid month (reported within 30 days),
  accidental annual purchase within 14 days without material use. Everything else case by case. The
  floor exists so a refused customer cannot argue "there was no policy" in a chargeback.
- **Prohibited item found: pause online payments**, not terminate. A report is not a finding, and bank
  transfer keeps working, so the trader can still sell while we look. Serious or repeated breach can
  end access.
- **Data requests: `privacy@ownashop.com`**, 30-day target, log kept. Published in `/privacy`,
  `PRIVACY.md` and Terms clause 16. The mailbox must actually exist before launch.
- **Entity: private limited liability company, not a business name.** A business name is not a legal
  person, so the individual carries unlimited liability for every trader dispute. `client/src/lib/legal.ts`
  holds `registeredName` / `rcNumber`; while empty, `/terms` shows a draft banner and is `noindex`.
  Filling those two strings is the whole switch; no clause changes.
- **Governing law: Nigerian law, exclusive Lagos State courts, 30 days of negotiation first.** Arbitration
  (AMA 2023) only if disputes must stay private or B2B customers arrive.
- **Customer records are deleted with the tenant.** `deleteTenantData` now also deletes customers,
  invoices, payments, stock adjustments and location activity. Before this, a trader could delete their
  account and leave every customer's name and phone number in the database — while `/privacy` claimed
  records were deleted immediately. Any new tenant-scoped collection must be added to that function.

## Design direction: Ink & Lime dashboard (2026-12-17)

- **Direction:** reworked the dashboard client around an "Ink & Lime" system inspired by the
  Behance Warehouse Management Dashboard reference (not a clone): off-white canvas
  (`#f4f5f1`), white `rounded-2xl` cards with `shadow-card`, permanently dark ink sidebar/top-bar
  chrome (`#171b14`), and one electric lime accent (`#c9f227`) reserved for active nav, the icon
  chip on the dark anchor KPI tile, progress rings, chart lines, and the highest-intent CTA inside
  dark panels.
- **Token strategy:** legacy names stay as aliases so existing screens inherit the world without a
  mass rewrite: `mainGreen` = ink `#161a12` in light / lime in dark; `brand-forest` = ink;
  `brand-soft` = pale lime; `primary` = ink in light, off-white in dark. Solid `bg-mainGreen`
  button/bar uses were migrated to `bg-primary` (with `text-primary-foreground`). New explicit
  tokens: `lime`, `lime-soft`, `lime-ink`, ink ramp `ink-50…950`, chrome tokens, status pairs
  unchanged in meaning. `DESIGN.md` documents the palette, scale, shell, and components.
- **Typography:** `@fontsource-variable/urbanist` added; `font-heading` = Urbanist Variable for
  headings, card titles, KPI figures and wordmark; body/data stays Inter Variable. Dashboard page
  titles are `font-heading text-2xl font-bold tracking-tight` with a plain-language subtitle; no
  uppercase eyebrow labels above page titles.
- **Components:** buttons are pills (`rounded-full`) with semantic `primary`; `StatBlock` became
  the standard KPI tile with an icon chip, optional round arrow action, and tones
  `neutral|brand|healthy|low|warm` (one `brand` dark tile per row); `SegmentedControl` pill switch;
  `DataTable` rounded card with 64px rows; inputs/search/selects pill or `rounded-xl`; empty states
  use a lime icon chip, Urbanist title, trader-language line, single primary action.
- **Dashboard home:** KPI row (dark period sales + money owed + invoices + stock alerts), sales
  trend SVG lime line/area chart with period segmented control, "Paid so far" conic ring,
  "How you got paid" provider breakdown, recent invoices list, stock watch; no-payment tenants get
  the restyled first-sale hero and setup checklist with progress ring.
- **Scope:** branch `design/ink-lime-dashboard`, not pushed or merged until the owner reviews.
  Screens not individually reworked inherit the remapped tokens; verify them before merging further.
- **Polish round (dark-mode edges):** the ink ramp keeps `ink-950/900` dark (panels, tooltips)
  while `ink-700/500/300/200/100/50` lift in dark mode, so `text-ink-500` and placeholders pass AA
  in both themes without per-screen `dark:` rewrites. Solid `bg-status-out` buttons pair white
  text in light with `dark:text-lime-ink` (white on the lighter dark red is 2.4:1; lime ink is
  7.4:1). `StatBlock` gained a `negative` tone for losses. New shared `EmptyState`
  (`client/src/components/ui/empty-state.tsx`) replaces illustration-image empty states; list
  screens use it with a lucide icon, Urbanist title, trader copy, and at most one action.
- **StatStrip:** `client/src/components/ui/stat-strip.tsx` wraps every KPI row. Below `sm` it is a
  horizontal snap scroller with edge-to-edge bleed, hidden scrollbar, `min-w-64` tiles (next card
  peeks), and `tabIndex=0` only while scrollable (ResizeObserver); from `sm` up it is the normal
  grid with configurable columns. Applied to dashboard, customers list/detail, invoices,
  payments, products, and reports.
- **E2E smoke:** `client/e2e/smoke.spec.ts` covers consent, keyboard login, sign-in, and a seeded
  business walk (list + anonymous public invoice page). `server/src/scripts/seed-e2e.ts` creates
  a verified owner with a seeded trial subscription (so gated writes stay open), one store,
  product, customer, invoice with a part payment, and writes `client/.e2e-seed.json` (gitignored).
  CI job `Client (e2e smoke)` runs it against a disposable Mongo replica set and the real API.
- **Products list location scope:** `/dashboard/products` opens filtered to the
  main (default) location. The page keeps `storeId` as `null` until the trader
  picks a location, derives the effective id from the default store, and lets
  "All locations" set an explicit empty value that is never overridden. The
  list query waits for the store list (`useProducts(params, { enabled })`) so
  the first request already carries the location.
- **Location filters everywhere:** the products, invoices, payments, and
  transfers lists share `LocationFilter` (`client/src/components/ui/location-filter.tsx`)
  and `useDefaultStoreId` (`client/src/features/stores/api.ts`). Each opens on the
  main location; `"all"` in state/URL is an explicit choice and is never
  overridden. Invoices and payments filter server-side (`storeId` query param;
  payments resolve the store's invoice ids first), transfers filter client-side
  because the whole list is already loaded.
- **Overdue transfer alerts:** `runNotificationCron` (`/cron-notifications`) also writes a
  `transfer_overdue` notification (transfers category, dedupe key `transfer_overdue:<id>`) once
  per `in_transit` transfer whose `expectedArrivalAt` has passed. Transfers without an ETA or
  still `requested` are not alerted.
- **Shelf/bin locator:** optional `binLocation` (trimmed, max 40 chars) on every
  `stockByLocation` row (product and variant rows). Set in the product form per location,
  returned on collapsed listed stock (first matching row), shown on product detail (flat
  products as a chip, variants in the variant card) and as a "Shelf / bin" column on the
  location view. Partial product updates preserve existing bin codes.
- **Pick lists:** invoice detail returns a `pickList` derived on read from product/variant
  stock rows at the invoice's location (duplicate product/variant lines merged, items with a
  shelf code sorted by shelf then name). Transfer detail returns `fromBinLocation` from the
  source location's stock row. The client `PickList` component renders a check-off checklist
  with per-document localStorage persistence (`ownashop:pick-list:<scope>`), name/SKU/shelf
  filtering, and exact-SKU scan-to-tick (variant SKU only; products have no SKU field).
  Shown on invoice detail (hidden when void) and on requested transfer detail.
- **Suppliers & purchase orders:** `Supplier` is a separate tenant-scoped model (not a customer).
  Purchase orders are `draft` → `ordered` → `partially_received` → `received` or `cancelled`,
  numbered `PO-0001` via `tenant.purchaseOrderSequence`, and snapshot product name/SKU/unit cost
  and supplier contact at creation. Editing is draft-only; cancelling is draft/ordered only.
  Receiving is line-index based and accepts partial quantities; each receipt adds stock at the
  delivery location (`new` condition, variant rows for variant products), writes a
  `StockAdjustment` with reason `restock`, logs a `receipt` location activity, and bumps the
  `products` cache. Stock math and summary refresh live in `server/src/libs/stock-levels.ts`
  shared with stock transfers. Open purchase orders block supplier deactivation. Writes require
  an active subscription; supplier delete and PO order/cancel are owner/manager, supplier
  create/update and PO create/edit/receive include staff. Client has a **Buy** sidebar group
  with `/dashboard/suppliers`, `/dashboard/purchase-orders`, `/new`, and `/:purchaseOrderId`.
- **Restock suggestions, PO overdue alerts, supplier WhatsApp share:** `GET
  /v1/purchase-orders/suggestions` combines sales velocity (`estimateProductLocations`), location
  thresholds/lead times, and open purchase-order remaining quantities. `server/src/libs/restock.ts`
  holds the pure reason/quantity/urgency rules (cover = lead time + 14 days; fallback target =
  twice the threshold; open orders subtract from the suggestion). Restock suggestions are
  statistical estimates from recent sales, not AI/ML. The client purchase-orders page renders a
  suggestion card whose "Create purchase order" link prefills the new-order form. PO detail pages
  add a WhatsApp share link (message built by `buildPurchaseOrderShareMessage`). `runNotificationCron`
  emits `purchase_order_overdue` once per open order past `expectedAt` (stock category).
- **Subscription cancellation and resume:** `Subscription.cancelledAt` records trial and paid
  cancellations (set by cancel and provider non-renewing/disabled webhooks, cleared on payment
  or resume) so the billing page can tell a cancelled trial apart from a running one. Cancelling
  a trial is idempotent; `trialReminderDue`/`trialEnded` skip cancelled trials. Paid cancellation
  can be undone before the period ends via `POST /v1/subscriptions/resume`, which re-enables the
  Paystack subscription (`enableSubscription`, sharing the email-token lookup with
  `disableSubscription`) before changing local state; provider failure returns `502` with no
  local change. Checkout is only offered in the UI when the server accepts it (none, expired,
  or trialing); mid-period plan changes and self-service card updates remain deferred.
- **Supplier returns and partial cancellation:** PO lines carry `returnedQuantity` and
  `cancelledQuantity` (default 0). `POST /v1/purchase-orders/:id/return` (owner/manager) is
  line-index based, capped by received-but-not-returned units and by current sellable stock at the
  delivery location (validated across all lines before any write), decrements `new` stock
  (variant-aware), writes `StockAdjustment` reason `supplier_return`, logs location activity type
  `supplier_return`, refreshes product summaries, bumps `products` cache, and audits
  `purchase_order_returned`; order status is unchanged. `POST /:id/cancel` now accepts optional
  `items`: omitted cancels all remaining (unreceived) quantity and closes the order; provided
  cancels only those quantities, keeping `ordered`/`partially_received` until nothing remains.
  Drafts cancel in full only; fully received orders still return 409. Receiving, remaining
  quantities, and restock suggestions subtract cancelled quantities. Client detail page adds a
  Return to supplier dialog, a partial "Cancel remaining" dialog (defaults to full remainder), and
  line cards showing ordered/received/returned/remaining plus cancelled/returnable counts.
- **Purchase orders (deferred):** automated supplier messaging (email/SMS), carrier/tracking, and
  variant-level restock suggestions are not implemented.
- **Launch hardening:** New account emails are canonicalized (trimmed lowercase) on registration,
  invites, and Better Auth `user.create.before` (covers OAuth). `server/src/libs/email-normalize.ts`
  plans a backfill that only rewrites legacy mixed-case rows and reports case duplicates as
  conflicts rather than merging accounts; `npm run migrate:normalize-emails` applies it to `user`
  and `invitation` (supports `--dry-run`). Added `npm run typecheck` and CI now uses it. Stale
  `sending` email recovery (10-minute reclaim) was already in `startEmailCron`; docs refreshed
  for home dashboard, location management, audit log, and transfer detail already existing.
- **Past-due card update link:** `GET /v1/subscriptions/current` exposes `canUpdateCard`
  (`active`/`past_due` with a Paystack subscription code), and owner-only
  `POST /v1/subscriptions/card-link` returns Paystack's hosted management link
  (`getSubscriptionManageLink` → `GET /subscription/:code/manage/link`, https-only). Provider
  failure returns `502`; ended periods are lazily expired and refused; `non_renewing` must resume
  first. The billing page shows "Update card" (primary when past due) and redirects to Paystack.
  Trial-ending, trial-ended, and dunning emails now link to `/dashboard/settings/billing` instead
  of `/onboarding?step=4`, which onboarded owners were redirected away from. Mid-period plan
  changes remain deferred.
- **Offline sale capture v1:** Offline invoices are created through `POST /v1/invoices` with a
  client-generated `idempotencyKey` (unique sparse index on `Invoice`). A replay returns the
  original invoice/token/payUrl (`200`) before stock, credit, numbering, or side effects run; a
  duplicate-key race after stock deduction restores the deducted stock and returns the original.
  The client keeps an IndexedDB database `ownashop-offline` with a per-user cached catalogue
  (customers, stores, products) and an outbox of pending invoices; device data is cleared on
  logout, account deletion, and when the signed-in user changes. Sync replays pending invoices on
  dashboard mount and when back online; network/auth/5xx/429 failures stay pending, while 4xx
  responses (stock shortfall, credit limit, validation, subscription) mark the invoice
  "needs attention" with the server message so the trader can edit quantities, retry, or discard
  it from the invoices page. Existing offline cash/manual payments stay in
  `ownashop.pending-payments.v1` localStorage and are now also cleared on logout; card payments
  and online checkout remain online-only. Positive `applyStockMoves` quantities now deduct stock
  and negative quantities restore it (the previous `+=` sign was inverted).

- **Customer statement (public, no-login):** `GET /statement/:customerId/:token` renders a
  server-rendered statement of a customer's issued bills and balances (newest first, latest 100,
  drafts and voided bills excluded from list and totals; total billed, paid, outstanding, credit
  on account). Open bills link to their `/pay/:token` page with the invoice token recomputed from
  `tokenVersion`; paid bills have no link. The capability token is an HMAC over
  `statement:<customerId>:<statementTokenVersion>` (constant-time compare, `statementTokenVersion`
  defaults to 0), so no token hash is stored and no backfill is needed; bumping the version
  revokes old links, and inactive/removed customers return 404. Owners/managers can revoke from the
  customer detail page ("Reset link") or `POST /v1/customers/:customerId/statement-link/rotate`,
  which bumps the version, audits `customer_updated`, and returns the fresh URL. Branding comes
  from the latest bill's store, falling back to the tenant's default store, with the owner's
  phone for WhatsApp contact. `GET /v1/customers/:customerId` now returns `statementUrl`; the
  customer detail page has a WhatsApp share button (to the customer's number), a copy-link button,
  and a reset-link confirmation. Shared public-page layout/helpers and the AA-contrast pill link
  styles live in `libs/public-page.ts` and are used by both the bill and statement pages. Overdue
  takes precedence over the "Part paid" chip for past-due partial bills.

- **Carried balances are consolidated, never copied:** `carryPreviousBalance` on a new invoice
  closes every older open (`sent`/`partial`, balance > 0) bill in the same transaction. Each
  source gets `carriedOutKobo += balance`, `balanceKobo = 0`, status `carried`, and a `carried`
  event; the new invoice records `carriedBalanceKobo` (the sum) and `carriedFrom` sources. A
  carried bill has no balance and is skipped by payment allocation, aging, reminders, and
  collection; paying the newer bill clears the moved debt once. Voiding an unpaid newer bill
  restores each source's `carriedOutKobo`/balance/status (`carried_back`); a `carried` bill, or
  any bill with `carriedOutKobo > 0` (e.g. a refund-reopened source), cannot be voided directly
  (409) because part of its debt lives on a newer bill. Void re-reads and validates the invoice
  and restores stock inside the same transaction, so concurrent payments/carries cannot be
  overwritten and aborted voids never leak stock. Refunds and chargebacks recompute balances
  with `invoiceBalanceKobo` (total - paid - carried out), so a refund on an old bill reopens
  only what was actually paid there. All aggregates that report billed money (invoice list
  summary, statement `billedKobo`, CSV export) sum `totalKobo - carriedBalanceKobo`; profit/
  revenue reports already use line items. Legacy rows are reconciled by
  `npm run migrate:carried-balances` (idempotent; skips `void`/`draft` and rows with
  `carriedFrom`; credits overpayments to customer credit and shrinks the succeeded payments'
  allocations to the invoice (capped at the unreversed portion, materializing legacy empty
  allocations first) so later refunds/chargebacks take the moved amount off credit rather than
  leaving it behind; `reversePaymentAcrossInvoices` routes any reversal beyond an invoice's
  current paid amount to customer credit too; cascades total reductions into newer bills that
  already carried the legacy bill; `--dry-run` uses a shared in-memory invoice overlay so
  multiple candidates preview the same state without writing). Reminder workflows for carried
  sources are cancelled after commit.
