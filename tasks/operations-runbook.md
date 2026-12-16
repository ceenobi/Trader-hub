# Operations runbook

What to watch, who hears about it, and what to do when a trader reports a
problem. Written for a small team running the beta; it should stay short enough
to actually be followed.

Related: [`beta-readiness.md`](./beta-readiness.md),
[`data-request-process.md`](./data-request-process.md).

---

## 1. Monitoring and uptime

### What to watch

| Check | URL | Means |
| --- | --- | --- |
| API readiness | `GET /health/ready` | 200 = API + MongoDB. **503 = the API is up but cannot serve.** Monitor this one. |
| API liveness | `GET /health` | 200 = the process answers. Render restarts the service from this, so it never fails on a database blip. |
| Web client | the deployed client URL | The marketing site and app shell load. |
| Public bill page | a test `/pay/:token` link | Customers can still pay. |
| Subscriptions webhook | Paystack dashboard, webhook delivery log | Renewals and disputes are arriving. |

### Where

- **Render** runs health checks against `/health` on both services
  (`ownashop-staging` and `ownashop-api`, confirmed 2026-12-15) and emails on
  failed deploys.
- **External monitor** (5-minute interval, email + phone alert): create a free
  UptimeRobot or Better Stack account and add `https://<api-host>/health/ready`
  and the client URL. Nothing exists yet - this is the remaining setup.
  - On Render's free plan the service sleeps, so the first check after a sleep
    is slow: set the monitor timeout to 60s and the failure threshold to 2
    before it alerts, or pay for an always-on instance.

### Who gets alerts

Decided 2026-12-15: operational alerts go to **`charlesmutob@gmail.com`**,
except Sentry, whose alert rules deliver to **`cobimbachu@gmail.com`**.

| Alert | Goes to | Why |
| --- | --- | --- |
| Uptime down (Sev 1) | `charlesmutob@gmail.com` + the owner's phone (SMS) | The phone is for the 2am case only. |
| Sentry: new issue, regression, spike | `cobimbachu@gmail.com` | Rules created 2026-12-16; triage daily during beta. |
| Failed deploy | Render's account email | Comes from Render automatically. |
| Payment webhook failures | `charlesmutob@gmail.com` | Check the Paystack delivery log during the daily review. |

`charlesmutob@gmail.com` is the **operational alerts** address. The public
**support** address stays `support@ownashop.com` (published across the product
and in the legal pages and checked daily). `privacy@ownashop.com` must still be
created for data requests.

### What "down" means

- **Sev 1:** `/health/ready` fails for more than 10 minutes, or payments cannot
  be recorded or confirmed.
- **Sev 2:** the client does not load, or one major flow (login, invoices) is
  broken for some users.
- **Sev 3:** a cosmetic or single-user problem.

---

## 2. Error tracking and tracing

### Setup (once)

1. Sentry projects live in the `cobi-mbachu` organisation:
   `node-express-ownashop` (API) and `react-ownashop` (client).
2. Set `SENTRY_DSN` on the **Render** API service (and staging) and
   `VITE_SENTRY_DSN` on the **Vercel** client project. Vite bakes `VITE_*` in
   at build time, so set it before the next deploy. Both are optional in the
   code, so nothing breaks without them - but nothing is reported either.
3. Set **`SENTRY_ENVIRONMENT`** per Render service: `staging` on
   `ownashop-staging`, `production` on `ownashop-api`. Both run
   `NODE_ENV=production`, so without this every event lands in one environment
   and you cannot tell a staging error from a real one.
4. Set **`SENTRY_AUTH_TOKEN`** on the Vercel project (production and preview) -
   an org token with the `org:ci` scope, created with
   `sentry token create cobi-mbachu/ownashop-vercel`. Without it the build
   still succeeds; it just ships no source maps.
5. Alert rules (created 2026-12-16): **a new issue**, **an issue regression**
   and **a spike** (>10 events in 5 minutes) email `cobimbachu@gmail.com`.
   Sentry does not post to phones on the free plan; the uptime monitor covers
   the phone alert.
6. PostHog is for product events, not errors. Do not use it as the alert channel.

### Environments

`SENTRY_ENVIRONMENT` separates `staging` from `production` on the API. The
client labels itself from Vercel: `VERCEL_ENV` becomes the environment
(`production` / `preview`), so a preview deploy never masquerades as
production. Filter by environment in Sentry before believing a spike.

### Releases and source maps

- **Release** = the deployed commit. Render injects `RENDER_GIT_COMMIT`, Vercel
  injects `VERCEL_GIT_COMMIT_SHA`; the SDKs read those automatically. Both can
  be overridden with `SENTRY_RELEASE`, and the client release must stay equal
  to the one its source maps were uploaded under, which is why `vite.config.ts`
  computes it once and passes it to both.
- **Client source maps** upload during the Vercel build through
  `@sentry/bundler-plugins`; hidden source maps are generated, uploaded, then
  deleted from the build output so the public site never serves them.
- **Server** runs TypeScript through `tsx`, so stack traces already name `.ts`
  files and line numbers; no build step or upload is involved, and Sentry reads
  the source for context from the files on the instance.
- Symptom of a broken upload: issues show minified frames like
  `index-BzFQp8Iu.js:1:20481`. Check the Vercel build log for
  `[sentry-vite-plugin]` and confirm `SENTRY_AUTH_TOKEN` is set. Then resend
  the release's artifacts by rebuilding that commit with the token.

Verified 2026-12-16, first deploy after setup (commit `34e6b37`):

| Check | Evidence |
| --- | --- |
| Staging tagged `staging` | 103 spans, release `34e6b37…` |
| Production tagged `production` | 65 spans, release `34e6b37…` |
| Local runs tagged `development` | traces with no release |
| Upload ran in the Vercel build | release `34e6b37…` appeared in `react-ownashop` at build time, and the deployed bundle carries a `sentry-dbid-` debug ID |
| Maps not public | `GET /assets/index-*.js.map` returns 403 |

A minified stack trace only appears once a real client error arrives, so the
first error after a deploy is the final check: open it and confirm the frame
names a source file (`src/...`) rather than `index-<hash>.js:1:12345`.

### Tracing

API tracing is on (added 2026-12-16, project `node-express-ownashop`). Every
request is traced locally; **10%** are traced in production.
`SENTRY_TRACES_SAMPLE_RATE` (0-1) overrides that for any environment.

Verified on staging 2026-12-16: 40 requests to `/v1/subscriptions/plans`
produced 5 route-named traces, matching the 10% rate. Locally, `sentry trace
list cobi-mbachu/node-express-ownashop` shows route-named transactions.

- Transactions are named by route (`GET /v1/products`), so Sentry groups
  performance by endpoint. Unmatched URLs show only the method, not the path.
- Sentry must initialise **before** Express is imported - the Express
  integration hooks the router at module load. `server/src/app.ts` imports
  `./config/sentry.js` first for that reason; moving it breaks route names.
- Cookies, request/response headers, bodies, query values and database query
  data are **not** sent (`dataCollection` in `server/src/config/sentry.ts`).
  A test trace with canary credentials confirmed none appear.

### Triage (daily during beta)

1. Open Sentry: new issues since yesterday.
2. For each: is it a real user failure or noise? Check the stack trace, the
   page/endpoint and how many people it hit.
3. Assign severity using the definitions above, log it (a row in the beta
   tracker or an issue on GitHub), and fix or plan it.
4. If it touches auth or money, treat it as Sev 1 even if only one person hit
   it - and check whether it can happen to everyone.

Never paste customer data, emails, tokens or request bodies into an issue. The
server strips cookies, headers and bodies before sending to Sentry; keep it
that way.

---

## 3. Incident response

1. **Detect** - monitor or a trader report.
2. **Acknowledge** - say who is looking at it, in the tracker.
3. **Assess** - what is broken, who is affected, is money or data at risk?
4. **Mitigate** - the fastest safe option:
   - recent deploy? Roll back in Render (deploy history -> previous deploy) or
     revert the commit on `main`.
   - provider issue (Paystack, MongoDB, Render)? Check their status pages and
     say so.
   - bad data? Stop writes if needed (e.g. pause the affected feature).
5. **Communicate** - email affected traders in plain language: what happened,
   what still works, what you are doing, when they will hear next.
6. **Resolve** - confirm with a real check (a request, a payment, a test), not
   "it looks fine".
7. **Write it down** - a few lines: cause, impact, fix, what would prevent it.

If personal data was exposed, switch to the breach section of
[`data-request-process.md`](./data-request-process.md): NDPC within 72 hours.

---

## 4. Support runbook

Channels: `support@ownashop.com` for product and billing, `privacy@ownashop.com`
for data requests (separate process). Target: first reply within one working
day during beta.

Always start with: the trader's **business name**, the **invoice number**, and
the **Paystack reference** if money is involved. You can look up the tenant and
payment from those.

### Common issues

**"I can't log in"**
- Five wrong passwords lock the account for 30 minutes - say so, do not unlock.
- Otherwise: send a password reset (Settings -> forgot password on the login page).
- Account suspended (`isSuspended`)? Check the reason before replying.
- Removed team member? They see `/access-removed`; the owner must re-invite.

**"A payment is not showing"**
- Paystack dashboard -> Transactions: search the reference. Is it `success`?
- If yes: the webhook may have been missed; the payment can be re-applied from
  the payment verification path. Check the API logs for the webhook.
- If no: the customer's payment did not complete - tell the trader to ask the
  customer for the Paystack receipt.
- Never record a payment just because a customer sent a screenshot: that is the
  exact scam the product exists to stop.

**"The invoice shows a balance but the customer paid"**
- Check the payment's `allocations`: a payment settles the oldest open bills
  first, so it may have paid a different invoice.
- A refund or a lost chargeback reopens the balance on purpose - check the
  invoice events for `refund` / `dispute`.
- Only correct a real mistake; if the books are right, explain them.

**"Online payments are paused"**
- Two lost chargebacks in 90 days. Explain what pause means: online checkout
  is off, **bank transfer still works**, nothing is deleted. Restoration is a
  deliberate review, not an automatic timer.

**"My customer says they were overcharged / I want to refund"**
- A refund is the trader's decision and money: they send it, then record it on
  the payment. Ownashop never moves it.
- A chargeback is the customer's bank: the trader responds in the Paystack
  dashboard within the bank's deadline (16 hours in Nigeria) or it auto-accepts.
- If a customer of the trader contacts us: explain who the seller is, forward
  it to the trader, and never release the trader's records.

**"My subscription expired"**
- Reads stay open, writes stop. Send them to Settings -> Billing; a payment
  restores access immediately.

**"Delete my account"** - the self-service path is Settings -> Account
(password + DELETE). Owners must remove team members first. If they cannot,
do it for them only after confirming identity from the account email.

**"I invited staff but they can't get in"** - check the invitation expired
(7 days) and whether they registered with a different email.

**"Someone changed something / who did this?"** - open the trader's
`GET /v1/admin/audit?tenantId=<id>` (admin only) or ask them to check
Settings -> Activity log. It records sign-ins, team and role changes, price
and cost edits, invoices, payments, refunds and settings changes, each with the
actor, time, and IP. Reading it yourself is recorded in their log too - that is
intended, so never browse a trader's trail out of curiosity.

### Access to trader data

- Support reads through the product (`/v1/admin/audit`, `/v1/auth/users`) are
  recorded in the audit trail automatically.
- Direct database access is **not** logged by the application. Rule: before
  opening the database for a trader's data, write down the tenant, the reason
  and the ticket in the support thread; after, note what was read. Two people
  for anything beyond a read.
- Never copy trader or customer records out of the system. The export exists
  for the trader, not for us.

### Escalate to the owner when

- money is missing or double-charged;
- a payment provider has reversed something unexpectedly;
- someone reports a data breach or asks for data (use the privacy process);
- a trader is angry about a suspension.

### Reply template

> Hi <name>, thanks for reaching out. I've looked at <business / INV-xxxx>.
> <What I found, in plain words.> <What I've done or what they should do next.>
> <If money is involved: what you confirmed and where it is.>
> Let me know if that doesn't match what you see.

---

## 5. Scheduled jobs (QStash, not Render)

Render cron jobs are a paid resource, so the schedules live in **QStash**
(region eu). The endpoints accept a verified QStash signature, so no shared
secret is copied into the scheduler; the `x-cron-secret` header still works for
manual runs.

**Production** (`ownashop-api.onrender.com`) - all five, added 2026-12-16:

| Endpoint | Cron (UTC) | Does |
| --- | --- | --- |
| `/cron-email` | `*/30 * * * *` | Email retry backstop + retention sweep |
| `/cron-low-stock` | `0 7 * * *` | Low-stock alerts (08:00 Lagos) |
| `/cron-subscriptions` | `0 * * * *` | Expire trials and stale paid periods |
| `/cron-notifications` | `0 8 * * *` | Daily notifications (09:00 Lagos) |
| `/cron-uploads` | `30 2 * * *` | Cleanup of unclaimed uploads |

**Staging** (`ownashop-staging.onrender.com`) - same endpoints, but the email
job runs every **6 hours** (`0 */6 * * *`) instead of every 30 minutes. Both
services are on Render's free plan, where a request resets the 15-minute idle
timer: a 30-minute email cron keeps staging awake about half of every hour
(~365 of the 750 free instance-hours/month). The slower cadence leaves that
budget to production, which is the environment users touch.

They must be two separate sets, never one set shared: each cron works on its
own database, so pointing production traffic at a staging schedule (or the
reverse) leaves one environment with no sweeps at all. Duplicate emails cannot
happen, because the queue claim is atomic per database.

QStash cron expressions are **UTC**, not Lagos time, and each schedule retries
3 times.

**Gotcha: never give a cron schedule a message body.** `verifyCronSecret` runs
before body parsing, so it verifies the signature against an empty body. A
message with a JSON body returns 401 and burns retries. Scheduled runs send no
body, which is correct; a manual test with a body will look like a config
failure when it is not.

Verified 2026-12-15: a signed QStash POST to `/cron-low-stock` on staging
returned 200, alerted 3 products and drained the email queue.
Verified 2026-12-16: a signed, bodyless QStash message to `/cron-subscriptions`
on **production** was `DELIVERED` with 200, so signatures and routing work
there too.

Where to change them: the Upstash console -> QStash -> Schedules (or the
Upstash MCP).

---

## 6. Before beta starts - remaining setup

- [x] External uptime monitor on `/health/ready` + client, alerting to
      `charlesmutob@gmail.com`: UptimeRobot HTTP monitors **Ownashop API**
      (`/health/ready`, id 805052536, every **60 minutes**) and **Ownashop
      Web** (`ownashop.vercel.app`, id 805052539, every 5 minutes - Vercel
      costs no Render hours), alert contact "Ownashop ops". `/health/ready`
      answers 503 when MongoDB is unreachable, so a database outage alerts too
      - `/health` alone would not.
      Why hourly on the API: Render gives 750 instance-hours/month per
      workspace, shared with other free projects, and a free service stays
      awake 15 minutes after any request. A check every 5 minutes would keep
      it awake 24/7 (~720 h); hourly costs ~180 h and leaves the rest to the
      other projects. An outage is noticed within the hour, and the first
      trader after a quiet period gets a cold start either way once the
      interval is above 15 minutes.
- [x] Sentry DSNs set: `SENTRY_DSN` on Render (`ownashop-api` and staging,
      both live 2026-12-15) and `VITE_SENTRY_DSN` on Vercel (production,
      already built into the last ready client deploy). A test event sent
      straight to the client DSN was accepted (HTTP 200), so ingestion works.
- [x] Sentry alert rules created 2026-12-16 (new issue, regression, spike ->
      email `cobimbachu@gmail.com`).
- [x] `SENTRY_ENVIRONMENT` set per Render service (staging / production) and
      `SENTRY_AUTH_TOKEN` on Vercel for source map uploads.
- [ ] `privacy@ownashop.com` created and receiving.
- [ ] `support@ownashop.com` exists or forwards to `charlesmutob@gmail.com`.
- [ ] Someone named to answer support. (Alerts recipient confirmed
      2026-12-15: `charlesmutob@gmail.com`.)

## 7. Audit trail - what to check

The activity log (`audit_logs`) is written best effort: a failed write is
logged as a warning and never fails the trader's action. The trade-off is that
a silent gap is possible, so check it occasionally:

- After a real action on staging (change a role, edit a price), open
  Settings -> Activity log and confirm the row appears with the right actor.
- In the API logs, `"Audit row could not be recorded"` means writes are
  failing - investigate immediately; the trader action still succeeded.
- Rows expire after 12 months through a Mongo TTL index. If rows look older
  than that, the TTL index is missing on that database (check
  `db.audit_logs.getIndexes()` for `createdAt_1` with `expireAfterSeconds`).
- Deleting a business deletes its rows. Platform rows (`admin_*` that were
  written with no tenant) survive, holding no business data beyond the id.
