# Deploying Ownashop

The API runs on **Render** (long-running Express server: SSE, cron endpoints, Paystack
webhooks), the client on **Vercel** (static SPA), and MongoDB stays on **Atlas**.

## 1. Domains (free-plan setup)

The planned setup is **no custom domain**: the client on `https://ownashop.vercel.app` and the
API on `https://ownashop-api.onrender.com`. Those are different sites, so the session cookie must
be `SameSite=None; Secure`. That is already configured in `server/src/config/auth.ts` for
production (development keeps Lax).

Caveats of cross-site cookies on free plans:

- `CLIENT_URL` must be exactly `https://ownashop.vercel.app` (CORS and trusted origins read it).
- Some browsers (notably Safari/iOS with third-party cookie blocking) may still refuse the
  cookie. Chrome and Firefox accept it over HTTPS. A custom domain later removes this risk.
- Render's free web service sleeps after inactivity, so the first request is slow (cold start)
  and the SSE stream reconnects when it wakes. That is expected, not a bug.

## 2. Render (API server)

Create a **Web Service** from this repo with:

- Root directory: `server`
- Build command: `npm ci --ignore-scripts && npm rebuild bcrypt esbuild`
- Start command: `npm start` (`tsx src/index.ts`; `tsx` is a production dependency)
- Health check path: `/health` (liveness - Render restarts the service from it)
- Readiness check for uptime monitors: `/health/ready` (returns 503 when MongoDB is
  unreachable, so a monitor catches a broken API; see `tasks/operations-runbook.md`)
- Region: closest to your users (Frankfurt works well for Nigeria; Atlas must allow Render's
  egress or `0.0.0.0/0` in its network access list).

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
POSTHOG_KEY=...                 # optional
POSTHOG_HOST=https://us.i.posthog.com
SENTRY_DSN=...                  # optional
SENTRY_ENVIRONMENT=production   # optional; "staging" on the staging service
SENTRY_RELEASE=                 # optional; defaults to RENDER_GIT_COMMIT
SENTRY_TRACES_SAMPLE_RATE=0.1   # optional; 0-1, defaults to 0.1 in production
```

Do not set `QSTASH_DEV` in production.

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
  (`cd server && npm run reindex:vectors`) and turn order capture on in
  Settings -> Business profile (owner only). Leaving `AI_API_KEY` unset keeps
  the feature hidden and everything else working.

## 3. Vercel (client)

Import the repo and set the project root to `client`.

```
VITE_API_URL=https://api.example.com/v1
VITE_POSTHOG_KEY=...            # optional
VITE_POSTHOG_HOST=https://us.i.posthog.com
VITE_SENTRY_DSN=...             # optional
SENTRY_AUTH_TOKEN=...           # optional; uploads source maps, org:ci token
```

`SENTRY_AUTH_TOKEN` is a build-time secret for the Sentry Vite plugin. Without it the
build still succeeds, it just ships no source maps. The client's release name is the
deployed commit (`VERCEL_GIT_COMMIT_SHA`), which is also what the maps are uploaded
under, and its environment comes from `VERCEL_ENV` (`production` / `preview`).

`VITE_*` values are baked in at build time, so change them in the project settings and
redeploy, not at runtime. `client/vercel.json` rewrites every path to `index.html` so deep links
and the 404 page work. There is no Vite proxy in production, so `VITE_API_URL` must be absolute.

## 4. Provider dashboards

- **Google Cloud Console** (OAuth client, Web application):
  - Authorized JavaScript origin: `https://app.example.com`
  - Authorized redirect URI: `https://api.example.com/api/auth/callback/google`
  - Keep `http://localhost:3800/api/auth/callback/google` for local development.
- **Paystack**: webhook URL `https://api.example.com/webhooks/paystack`; callback URLs must point
  at the Vercel origin. Enable `charge.success`, `invoice.create`, `invoice.update`,
  `invoice.payment_failed`, `subscription.create`, `subscription.disable`,
  `subscription.not_renew`, and `charge.dispute.*`; renewals need `subscription.create` and
  `invoice.update` (or a plan-tagged `charge.success`) to stay in sync.

## 5. Scheduling the cron endpoints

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

## 6. Platform admin accounts

The `/admin` portal uses separate staff accounts (`admin`, `super_admin`)
with no tenant membership. Both roles can read; only `super_admin` can suspend or
restore a business or pause/resume online payments from `/admin/businesses/:tenantId`.
Mutations are super-admin-only without 2FA enrollment, require the exact confirmation
phrase (`SUSPEND`, `RESTORE`, `PAUSE`, `RESUME`), require a reason for suspend/pause
(optional for restore/resume), return `{ changed: boolean }` (`changed: false` is a
no-op with no audit row), and record one audit row per actual change. Suspension and
payments pause are independent; manually resuming payments while lost chargebacks
remain in the 90-day window is allowed, and a later lost chargeback can auto-pause
again. No HTTP route can create or promote staff accounts; create the
first admin (or another staff account) from `server/` against the target database:

```
npm run admin:grant -- --email staff@example.com --name "Staff Name" --role admin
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

## 7. First-deploy checklist

1. `GET https://api.example.com/health` returns 200.
2. Register a new account on the Vercel site, verify the email, finish onboarding.
3. Log out and back in (cookie round trip across the two origins).
4. Google sign-in completes once.
5. Create a product and an invoice; pay a test invoice through Paystack and confirm the
   webhook marks it paid.
6. The bell and sidebar badges update (SSE works on Render).
7. Trigger each cron endpoint once with the secret.

## 8. Rollback

Render keeps previous deploys ("Rollback" in the service menu); Vercel can promote an older
deployment instantly. Database changes are additive (Better Auth collections), so rolling the
code back is safe.
