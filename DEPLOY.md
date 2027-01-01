# Deploying Ownashop

The API runs on **Render** (long-running Express server: SSE, cron endpoints, Paystack
webhooks), the client on **Vercel** (static SPA), and MongoDB stays on **Atlas**.

## 1. Environments and branches

One Vercel project (`ownashop`) and two Render web services are driven by two
long-lived branches:

| Environment | Git branch | Render API | Vercel client | Database |
| --- | --- | --- | --- | --- |
| Production | `main` | `ownashop-api` → `https://ownashop-api.onrender.com` | `ownashop` production → `https://ownashop.vercel.app` | `ownashop-prod` |
| Staging | `staging` | `ownashop-staging` → `https://ownashop-staging.onrender.com` | `ownashop` preview from `staging` → `https://ownashop-preview.vercel.app` | `ownashop_staging` |

Workflow:

```
feature branch -> PR into staging -> CI green -> squash merge into staging
staging -> auto-deploy Render staging + Vercel staging branch -> smoke test
staging -> promotion PR into main -> CI green -> squash merge into main
main -> auto-deploy Render production + Vercel production
merge main back into staging immediately after every promotion
hotfix: branch from main -> PR into main -> squash merge -> merge main back into staging
```

CI (`.github/workflows/ci.yml`) runs on pull requests and pushes to `staging`,
`main`, and `master`. The `staging` branch is permanent and must stay in sync
with `main`. Squash feature PRs into `staging`, and squash promotion PRs
(`staging` -> `main`) too: `main` enforces a linear history, so GitHub rejects
merge commits there. Immediately after every promotion (and every hotfix on
`main`), merge `main` back into `staging` (`git merge main` while on `staging`)
so `main` is an ancestor of `staging` again. That keeps the next promotion PR
free of unrelated conflicts; the temporary sync merge commit stays on `staging`
and is flattened by the next squash promotion.

Vercel only builds the client when files under `client/` change (Ignored Build
Step); server-, test-, and docs-only commits show `CANCELED` deployments and
the environment aliases keep the latest READY client deployment. Verify Render
`/health` and the live deploy commit for API-only changes, and verify the
served bundle's API host on both environment aliases after client changes.

Vercel's stable staging URL is the dedicated preview domain
`https://ownashop-preview.vercel.app`, assigned to the `staging` branch in the
single `ownashop` project and linked to all deployments from that branch.
Vercel Authentication (SSO protection) is disabled on `ownashop` so that domain
is publicly reachable; that also makes other preview deployment URLs public.
Never put secrets in `VITE_*` variables (they are baked into the client bundle
regardless). If preview URLs need to be private again, assign a custom branch
domain to `staging` and re-enable Vercel Authentication with "all except custom
domains".

## 2. Domains (free-plan setup)

The setup is **no custom domain**: production uses the client on
`https://ownashop.vercel.app` and the API on `https://ownashop-api.onrender.com`;
staging uses the dedicated preview domain `https://ownashop-preview.vercel.app`
(linked to all deployments from `staging`) and
`https://ownashop-staging.onrender.com`. Each client/API pair is cross-site, so
the session cookie is `SameSite=None; Secure` (already configured in
`server/src/config/auth.ts` for production; development keeps Lax).

Caveats of cross-site cookies on free plans:

- `CLIENT_URL` must exactly match the client origin: `https://ownashop.vercel.app`
  in production and `https://ownashop-preview.vercel.app` in
  staging (CORS and trusted origins read it).
- Some browsers (notably Safari/iOS with third-party cookie blocking) may still refuse the
  cookie. Chrome and Firefox accept it over HTTPS. A custom domain later removes this risk.
- Render's free web service sleeps after inactivity, so the first request is slow (cold start)
  and the SSE stream reconnects when it wakes. That is expected, not a bug.

## 3. Render (API server)

Create a **Web Service** from this repo with:

- Root directory: `server`
- Build command: `corepack enable && yarn install --immutable`
- Start command: `yarn start` (`tsx src/index.ts`; `tsx` is a production dependency)
- Health check path: `/health` (liveness - Render restarts the service from it)
- Readiness check for uptime monitors: `/health/ready` (returns 503 when MongoDB is
  unreachable, so a monitor catches a broken API; see `tasks/operations-runbook.md`)
- Region: closest to your users (Frankfurt works well for Nigeria; Atlas must allow Render's
  egress or `0.0.0.0/0` in its network access list).

Existing services (`ownashop-api`, `ownashop-staging`) are configured in the Render
dashboard, so update their Build Command to
`corepack enable && yarn install --immutable` and Start Command to `yarn start`
when deploying the Yarn migration. `corepack` is bundled with Node 22 (set the
service's Node version to 22 if it is not already).

Environment variables:

```
NODE_ENV=production
PORT=<Render sets it>
MONGO_URI=...
DB_NAME=...
BETTER_AUTH_SECRET=...          # openssl rand -base64 32
BETTER_AUTH_URL=https://api.example.com
CLIENT_URL=https://app.example.com
PUBLIC_API_URL=https://api.example.com
INVOICE_TOKEN_SECRET=...
CRON_SECRET=...
BREVO_API_KEY=...
EMAIL_OWNER=...
PAYSTACK_SECRET_KEY=...
PAYSTACK_PLAN_MONTHLY=...
PAYSTACK_PLAN_SIX_MONTHS=...
PAYSTACK_PLAN_ANNUAL=...
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
UPSTASH_REDIS_REST_URL=...
UPSTASH_REDIS_REST_TOKEN=...
QSTASH_TOKEN=...
QSTASH_CURRENT_SIGNING_KEY=...
QSTASH_NEXT_SIGNING_KEY=...
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_SECRET_KEY=...
AI_API_KEY=...                  # optional; order capture is hidden without it
AI_MODEL=...
AI_BASE_URL=https://api.openai.com/v1
AI_EMBEDDING_MODEL=...          # optional; only if the app embeds text itself
AI_TRANSCRIPTION_MODEL=...      # optional; voice order capture uses it
UPSTASH_VECTOR_REST_URL=...     # optional; fuzzy matching falls back to MongoDB
UPSTASH_VECTOR_REST_TOKEN=...
PREMBLY_SECRET_KEY=...          # optional; test_sk_/live_sk_ prefix; Tier 1 checks return 503 while unset
BETA_AGREEMENT_VERSION=...      # optional; unset = gate off; must match an approved catalog entry or startup fails
POSTHOG_KEY=...                 # optional
POSTHOG_HOST=https://us.i.posthog.com
SENTRY_DSN=...                  # optional
SENTRY_ENVIRONMENT=production   # optional; "staging" on the staging service
SENTRY_RELEASE=                 # optional; defaults to RENDER_GIT_COMMIT
SENTRY_TRACES_SAMPLE_RATE=0.1   # optional; 0-1, defaults to 0.1 in production
```

Do not set `QSTASH_DEV` in production.

Service branches and environment differences:

- `ownashop-api` (production): branch `main`, `NODE_ENV=production`,
  `DB_NAME=ownashop-prod`, `SENTRY_ENVIRONMENT=production`,
  `CLIENT_URL=https://ownashop.vercel.app`, `BETTER_AUTH_URL`/`PUBLIC_API_URL`
  = `https://ownashop-api.onrender.com`.
- `ownashop-staging` (staging): branch `staging`, `NODE_ENV=production`,
  `DB_NAME=ownashop_staging`, `SENTRY_ENVIRONMENT=staging`,
  `CLIENT_URL=https://ownashop-preview.vercel.app`,
  `BETTER_AUTH_URL`/`PUBLIC_API_URL` =
  `https://ownashop-staging.onrender.com`.
- Render API service updates do not deploy by themselves; push to the configured
  branch (or trigger a deploy) after changing branch/env settings.

### Connecting the AI provider (optional)

AI order capture stays hidden until these exist on the service. Any
OpenAI-compatible endpoint works; OpenCode's inference API is one:

```
AI_BASE_URL=https://opencode.ai/inference/openai/v1
AI_API_KEY=<Console API key>                # Render env only, never the repo
AI_MODEL=deepseek-v4.1-flash                # text + photo extraction
AI_TRANSCRIPTION_MODEL=whisper-large-v3-turbo   # voice notes
# Optional: fuzzy name matching (Upstash Vector index, one namespace per tenant)
UPSTASH_VECTOR_REST_URL=...
UPSTASH_VECTOR_REST_TOKEN=...
```

- `AI_EMBEDDING_MODEL` is not needed: Upstash Vector embeds the catalogue.
- Free-tier models on OpenCode's inference API are refused (HTTP 403) to
  non-OpenCode clients; the app needs paid models or a Go subscription.
- After deploying, fill the Vector index once
  (`cd server && yarn reindex:vectors`) and turn order capture on in
  Settings -> Business profile (owner only). Leaving `AI_API_KEY` unset keeps
  the feature hidden and everything else working.
- OpenCode's inference API is the named AI sub-processor (DeepSeek for order
  extraction, Whisper for voice transcription); `/privacy` and `PRIVACY.md`
  describe the flow. Do not enable live capture in production until the owner
  has reviewed the sub-processor terms.

### Beta agreement gate (optional, default off)

- With `BETA_AGREEMENT_VERSION` unset/empty, registration, invitation
  acceptance, Google sign-in and `/v1/legal/beta-agreement` behave as before.
- The approved document catalog lives in `server/src/libs/beta-agreement.ts`.
  It ships **empty**; never add draft, placeholder, or counsel-unapproved text.
  A non-empty `BETA_AGREEMENT_VERSION` that has no matching immutable catalog
  entry fails startup instead of silently disabling the gate.
- Activation order: (1) deploy code with the catalog entry added while the env
  var is still unset; (2) set `BETA_AGREEMENT_VERSION=<approved-version>` on
  **staging** first; (3) verify `/beta-agreement` renders the exact approved
  text/version/effective date, registration and both invitation paths require
  the checkbox and store version + server timestamp, missing/wrong version
  returns `400` before creating anything or claiming the invite, export includes
  the fields, direct Better Auth account-creation/social routes
  (`/api/auth/sign-up/email`, `/api/auth/sign-in/email-otp`,
  `/api/auth/email-otp/send-verification-otp`, `/api/auth/sign-in/social`,
  `/api/auth/callback/*`) are blocked (`403`), and Google is absent from
  `/v1/auth/providers` and the auth screens; (4) enable in production only
  after owner approval. See `tasks/beta-agreement.md`. The Better Auth
  organization-plugin HTTP endpoints are always blocked (Ownashop has its own
  team/invitation endpoints), and `emailOTP` disables sign-up so OTP sign-in
  cannot create accounts even when the gate is off.
- **Google is disabled while the gate is active** because there is no safe
  pre-OAuth acceptance step; existing Google sessions expire naturally.
  Existing accounts are not retroactively prompted.
- `GET /v1/legal/beta-agreement` is public and `no-store`; it returns
  `{ enabled: false }` while off or the exact immutable document while active.
- Rollback: unset `BETA_AGREEMENT_VERSION` and restart. Accepted evidence stays
  on user/invitation records as history. To change wording later, publish a new
  version/effective date; never edit an accepted catalog entry.

## 4. Vercel (client)

The single `ownashop` project imports this repo with the project root set to
`client`. Production deployments come from `main`; preview deployments for the
`staging` branch serve the staging client at its preview domain
`https://ownashop-preview.vercel.app`. `ssoProtection` is disabled on the
project (see section 1), so keep all preview URLs safe to expose.

```
VITE_API_URL=https://ownashop-api.onrender.com/v1   # production + default preview
VITE_API_URL=https://ownashop-staging.onrender.com/v1  # preview override for branch `staging`
VITE_POSTHOG_KEY=...            # optional
VITE_POSTHOG_HOST=https://us.i.posthog.com
VITE_SENTRY_DSN=...             # optional
SENTRY_AUTH_TOKEN=...           # optional; uploads source maps, org:ci token
```

The second `VITE_API_URL` is a branch-scoped Preview variable for Git branch
`staging` (Vercel project settings → Environment Variables → Preview → branch
`staging`; CLI: `vercel env add VITE_API_URL preview --git-branch staging`).
The global value points at production and applies to production and all other
preview branches.

`SENTRY_AUTH_TOKEN` is a build-time secret for the Sentry Vite plugin. Without it the
build still succeeds, it just ships no source maps. The client's release name is the
deployed commit (`VERCEL_GIT_COMMIT_SHA`), which is also what the maps are uploaded
under, and its environment comes from `VERCEL_ENV` (`production` / `preview`).

Dependencies install with Yarn 4 (Corepack reads `packageManager` from
`client/package.json`, lockfile `client/yarn.lock`), which Vercel detects from
`yarn.lock`. If the project has a custom Install Command, set it to
`yarn install --immutable`.

`VITE_*` values are baked in at build time, so change them in the project settings and
redeploy, not at runtime. `client/vercel.json` rewrites every path to `index.html` so deep links
and the 404 page work. There is no Vite proxy in production, so `VITE_API_URL` must be absolute.

## 5. Provider dashboards

- **Google Cloud Console** (OAuth client, Web application):
  - Authorized JavaScript origin: `https://ownashop.vercel.app` (and
    `https://ownashop-preview.vercel.app` if staging uses Google sign-in)
  - Authorized redirect URI: `https://ownashop-api.onrender.com/api/auth/callback/google` (and
    `https://ownashop-staging.onrender.com/api/auth/callback/google` for staging)
  - Keep `http://localhost:3800/api/auth/callback/google` for local development.
- **Paystack**: webhook URL `https://ownashop-api.onrender.com/webhooks/paystack` (staging:
  `https://ownashop-staging.onrender.com/webhooks/paystack`); callback URLs must point
  at the matching Vercel origin. Enable `charge.success`, `invoice.create`, `invoice.update`,
  `invoice.payment_failed`, `subscription.create`, `subscription.disable`,
  `subscription.not_renew`, and `charge.dispute.*`; renewals need `subscription.create` and
  `invoice.update` (or a plan-tagged `charge.success`) to stay in sync.

## 6. Scheduling the cron endpoints

Nothing in the app calls these on a timer, so schedule them (QStash schedules or Render cron
jobs) with the `x-cron-secret` header set to `CRON_SECRET`:

| Endpoint | Suggested cadence |
| --- | --- |
| `GET /cron-email` | every 5–10 minutes (email queue + retention sweep) |
| `GET /cron-subscriptions` | hourly |
| `GET /cron-uploads` | daily |
| `GET /cron-low-stock` | daily |
| `GET /cron-notifications` | every 15 minutes or hourly |

Skip `/cron-email` only if you accept slower email delivery and no retention cleanup.

## 7. Platform admin accounts

The `/admin` portal uses separate staff accounts (`admin`, `super_admin`)
with no tenant membership. Both roles can read; only `super_admin` can suspend or
restore a business or pause/resume online payments from `/admin/businesses/:tenantId`.
Mutations are super-admin-only without 2FA enrollment, require the exact confirmation
phrase (`SUSPEND`, `RESTORE`, `PAUSE`, `RESUME`), require a reason for suspend/pause
(optional for restore/resume), return `{ changed: boolean }` (`changed: false` is a
no-op with no audit row), and record one audit row per actual change. Suspension and
payments pause are independent; manually resuming payments while lost chargebacks
remain in the 90-day window is allowed, and a later lost chargeback can auto-pause
again.

Staff management is available in the admin portal at `/admin/staff` for
`signed-in` staff. Both staff roles can read the directory; only `super_admin`
can add staff or run the staff controls (an `admin` gets 403
`details.code = "ADMIN_SUPER_ADMIN_REQUIRED"`):

- `GET /v1/admin/staff` — searchable/filterable staff list (role, status,
  page, limit). The safe DTO covers name, email, role, active/suspended state,
  security flags (`twoFactorEnabled`, `emailVerified`), last sign-in and creation
  date; it never includes password hashes, TOTP secrets or session data.
- `POST /v1/admin/staff` — creates a verified staff account (name, email,
  role `admin|super_admin`). The response returns a generated one-time
  password exactly once; it is never stored or logged. Duplicate emails and
  emails with any business `member` row are refused.
- `POST /v1/admin/staff/:userId/{promote,demote,suspend,restore,revoke-sessions,reset-2fa}`
  — each requires its exact confirmation phrase (`PROMOTE`, `DEMOTE`,
  `SUSPEND`, `RESTORE`, `REVOKE`, `RESET`); suspend and reset-2fa require a
  trimmed 1–300 character reason, the others accept an optional reason. Every
  mutation is idempotent (`{ changed: boolean }`, no audit row on a no-op) and
  writes one audit row per actual change (`staff_created`, `staff_promoted`,
  `staff_demoted`, `staff_suspended`, `staff_restored`,
  `staff_sessions_revoked`, `staff_two_factor_reset`) with actor/IP/user-agent.
  Role changes, suspension, session revocation and 2FA reset sign the target
  out. Demote, suspend, revoke-sessions and reset-2fa refuse self-action, and
  the last active super admin can be neither demoted nor suspended. Resetting
  2FA deletes the target's Better Auth `twoFactor` rows, clears pending
  challenge/trusted-device verification records, flips `twoFactorEnabled` off
  and revokes sessions.
- `admin_staff_listed` is recorded for each staff directory read.

Support actions (Phase 3, `super_admin` only, local records only - no Paystack,
Brevo or QStash calls) are available in the admin UI and API. Each requires a
trimmed 1–300 character reason and an exact confirmation phrase, returns only
`{ changed: boolean }` with `Cache-Control: no-store`, writes no audit row on a
no-op, and records one audit row per actual change:

- `POST /v1/admin/webhook-events/:eventId/retry` (`RETRY`,
  `webhook_event_retried`) — replays a failed `charge.success` delivery whose
  reference still matches a pending local `SubscriptionPayment` or invoice
  `Payment` for the same business, using the existing idempotent processors in
  a `localOnly` mode and the delivery time as `paidAt`. Local-only mode commits
  payment state but suppresses workflow cancellation, analytics, notifications,
  receipt email and the processor audit row, so the only write besides local
  state is the single `webhook_event_retried` audit row. Other event
  types/outcomes, missing references or a business mismatch return 409;
  unsupported events stay manual Paystack dashboard work.
- `POST /v1/admin/email-queue/:emailId/retry` (`RETRY`,
  `email_queue_retried`) — never reads or returns recipient/subject/body/error
  text and never sends mail. Dead failures (`retryCount >= maxRetries`) are
  atomically requeued with `retryCount: 0`, `maxRetries` raised to at least 1
  and error fields cleared; failures with attempts left and a future
  `nextRetryAt` are made due now. `sent` and `sending` rows return 409; `queued`
  or already-due rows are no-ops.
- `POST /v1/admin/businesses/:tenantId/subscription/reconcile` (`RECONCILE`,
  `subscription_repaired`) — derives status from stored period/trial dates
  (including recovering an expired row with a current period or trial) and
  backfills a missing `trialEndsAt` from `trialStartedAt`; `pending` is left
  alone.
- `POST /v1/admin/businesses/:tenantId/subscription/apply-payment` (`APPLY`,
  `subscription_repaired`) — restores plan, status, period end and
  `lastPaymentReference` from the latest succeeded local `SubscriptionPayment`
  whose `periodEnd` still covers now, mirrors webhook activation (only a
  subscription currently marked `non_renewing` stays non-renewing; a cancelled
  trial or expired row with a covering payment becomes active and renewing and
  clears `cancelledAt`), never shortens an existing later period end and clears
  stale trial/dunning workflow run IDs.

The first admin still has to be bootstrapped from `server/` against the target
database (or use this CLI for repairs); it never demotes and only creates or
promotes member-less accounts:

```
yarn admin:grant --email staff@example.com --name "Staff Name" --role admin
# options: --role admin|super_admin (default admin), --dry-run
```

- A new email creates a verified staff account and prints a one-time password
  once; store it immediately and change it after first sign-in. `--name` is
  required when creating.
- An existing member-less account is promoted without changing its password;
  existing sessions are revoked.
- Emails belonging to a business account (any `member` row) are refused, and
  the script never demotes a staff account.
- Unless `--dry-run` is passed, the grant writes an `admin_granted` audit row.
- After signing in at `/admin/login`, staff must enroll TOTP 2FA at
  `/admin/setup-2fa` before any admin data is served. 2FA is stored by the
  existing Better Auth two-factor plugin; no additional environment variables
  are required. Admin data comes only from the existing MongoDB connection;
  rate limiting uses the app's shared limiter (Upstash Redis when configured,
  MongoDB fallback). Admin views make no live Paystack, Brevo, QStash,
  Cloudinary or Upstash data calls.

## 8. First-deploy checklist

1. `GET https://ownashop-api.onrender.com/health` and
   `GET https://ownashop-staging.onrender.com/health` return 200.
2. Register a new account on the Vercel site, verify the email, finish onboarding.
3. Log out and back in (cookie round trip across the two origins).
4. Google sign-in completes once.
5. Create a product and an invoice; pay a test invoice through Paystack and confirm the
   webhook marks it paid.
6. The bell and sidebar badges update (SSE works on Render).
7. Trigger each cron endpoint once with the secret.
8. On staging, confirm the client bundle calls the staging API (not production)
   and that auth cookies/CORS work on `https://ownashop-preview.vercel.app`.

## 9. Rollback

Render keeps previous deploys ("Rollback" in the service menu); Vercel can promote an older
deployment instantly. Database changes are additive (Better Auth collections), so rolling the
code back is safe.

To disable the beta agreement gate without a code rollback, unset
`BETA_AGREEMENT_VERSION` on the Render service and let it restart. Existing
acceptance fields on user/invitation records remain as historical evidence.
