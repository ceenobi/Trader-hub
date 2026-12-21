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
POSTHOG_KEY=...                 # optional
POSTHOG_HOST=https://us.i.posthog.com
SENTRY_DSN=...                  # optional
SENTRY_ENVIRONMENT=production   # optional; "staging" on the staging service
SENTRY_RELEASE=                 # optional; defaults to RENDER_GIT_COMMIT
SENTRY_TRACES_SAMPLE_RATE=0.1   # optional; 0-1, defaults to 0.1 in production
```

Do not set `QSTASH_DEV` in production.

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
  at the Vercel origin.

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

## 6. First-deploy checklist

1. `GET https://api.example.com/health` returns 200.
2. Register a new account on the Vercel site, verify the email, finish onboarding.
3. Log out and back in (cookie round trip across the two origins).
4. Google sign-in completes once.
5. Create a product and an invoice; pay a test invoice through Paystack and confirm the
   webhook marks it paid.
6. The bell and sidebar badges update (SSE works on Render).
7. Trigger each cron endpoint once with the secret.

## 7. Staging environment

Staging mirrors production with its own API and client, so a change can be
tested at a real URL instead of `localhost` pointed at the staging API.

| Piece | Staging | Production |
| --- | --- | --- |
| API (Render) | `https://ownashop-staging.onrender.com` | `https://ownashop-api.onrender.com` |
| Client (Vercel) | `https://ownashop-staging.vercel.app` | `https://ownashop.vercel.app` |
| Mongo database | `ownashop_staging` (same Atlas cluster) | `ownashop-prod` |

Both Render services and both Vercel projects deploy the `main` branch, so a
push updates staging and production together (staging first if you want a
check).

Staging API environment (only the values that differ from production):

```
CLIENT_URL=https://ownashop-staging.vercel.app   # exact origin: CORS, trusted origins, email links, Paystack callback
PUBLIC_API_URL=https://ownashop-staging.onrender.com
SERVER_URL=https://ownashop-staging.onrender.com
ALLOWED_ORIGINS=                                  # optional extra origins, e.g. http://localhost:3900 for local dev
NODE_ENV=production                               # SameSite=None cookies; without it cross-site login silently fails
PAYSTACK_SECRET_KEY=...                            # Paystack TEST key
PAYSTACK_PLAN_MONTHLY=...                          # test-mode plan codes
PAYSTACK_PLAN_SIX_MONTHS=...
PAYSTACK_PLAN_ANNUAL=...
SENTRY_ENVIRONMENT=staging
```

Staging Vercel project (`ownashop-staging`, root directory `client`):

```
VITE_API_URL=https://ownashop-staging.onrender.com/v1
```

`VITE_*` values are baked in at build time; change them in the project settings
and redeploy. The production project keeps its own `VITE_API_URL` pointing at
the production API - never point one client at the other environment's API.

Provider dashboards for staging:

- **Google Cloud Console:** add `https://ownashop-staging.vercel.app` to the
  authorized JavaScript origins. The redirect URI stays on the API origin
  (`https://ownashop-staging.onrender.com/api/auth/callback/google`).
- **Paystack:** webhook `https://ownashop-staging.onrender.com/webhooks/paystack`.
  The checkout callback is built from `CLIENT_URL`, so it returns to the staging
  client automatically.

To run the local Vite client against the staging API instead:
`API_PROXY_TARGET=https://ownashop-staging.onrender.com npm run dev` in `client/`.

## 8. Rollback

Render keeps previous deploys ("Rollback" in the service menu); Vercel can promote an older
deployment instantly. Database changes are additive (Better Auth collections), so rolling the
code back is safe.
