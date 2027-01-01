# Beta readiness

Assessment from 2026-12-15 (PRs #23-#33), for inviting the first real traders.
Scores and reasoning are in the conversation; this file is the working checklist.

**Verdict at that date:** closed beta with a punch list. Not ready for a public
"beta launch" until the company is registered and the Terms are in force.

## P0 - before the first 10 beta users

| # | Item | Owner | State |
| --- | --- | --- | --- |
| 1 | Create `privacy@ownashop.com` and prove it receives | owner | Open - `ownashop.com` has no MX records (checked 2027-01-01); three documents already publish it |
| 2 | Run the data-request process | owner | Process written: [`data-request-process.md`](./data-request-process.md) |
| 3 | Register with the NDPC | owner | Prep notes: [`ndpc-registration.md`](./ndpc-registration.md) |
| 4 | Beta agreement users accept | owner + counsel | **Plumbing done 2027-01-01 (default-off)** - versioned acceptance/evidence, `/v1/legal/beta-agreement`, `/beta-agreement`, and signup/invite gate implemented with an empty approved-document catalog and `BETA_AGREEMENT_VERSION` unset; blocked on counsel-approved wording/version/effective date before activation. Draft/markers remain in [`beta-agreement.md`](./beta-agreement.md). |
| 5 | Alert when the API is down or erroring | owner | **Done** - Render health checks, external UptimeRobot monitors, and Sentry DSNs/rules/source maps are set up; see [`operations-runbook.md`](./operations-runbook.md) §6. |
| 6 | One real Paystack dispute from the dashboard | owner | Logic is tested with signed webhooks; the provider path is not |

### Item 5 in detail

- Render runs health checks against `/health` on **both** services
  (`ownashop-staging` and `ownashop-api`, confirmed 2026-12-15) and emails on
  failed deploys.
- `/health/ready` was added: it returns 503 when MongoDB is unreachable, so an
  uptime monitor can detect a broken API instead of a process that answers.
- **Done:** UptimeRobot monitors the API `/health/ready` endpoint and the
  client, and Sentry projects, DSNs, alert rules, environment tags, and client
  source maps are configured as recorded in
  [`operations-runbook.md`](./operations-runbook.md) §6.

## P1 - during beta

- **Beta readiness staging smoke:** procedure and results record are in
  [`smoke-test.md`](./smoke-test.md) §6 (disposable trader, Paystack test mode
  only). Pending staging deployment of the beta-readiness branch; gate-active
  checks run only after counsel-approved copy is published.
- **Offline capture (final beta scope).** Device storage keeps the cached
  customers, locations, and products plus an outbox of invoices created or
  saved on the device waiting to sync, and queued cash/manual payments
  (`ownashop.pending-payments.v1`). Payment capture while offline is
  implemented (queue + idempotent replay) and a service worker caches the app
  shell, so a reload with no connection still opens the app. The offline
  invoice form and outbox list load from device storage with no connection
  (local queries use TanStack Query `networkMode: "always"`). **Not in scope:**
  a cached copy of the server invoice list or invoice details, TanStack Query
  persistence, and offline card/online checkout. The marketing page's "works
  offline" claim covers the loaded app, the offline invoice form/outbox, and
  the saved payment queue.
- Integration tests: **done** - `src/tests/` now covers tenant deletion
  (including Better Auth rows and another tenant's data) and payment reversal
  against a real MongoDB. They run in CI against a `mongo` service container
  and skip locally unless `TEST_MONGO_URI` is set.
- Support runbook: stuck payment, refused refund, suspended payments -
  **written** in [`operations-runbook.md`](./operations-runbook.md) §4.
- Audit trail: **built** - auth events, team access, catalogue, money,
  settings and Ownashop support reads are recorded with actor, time and IP;
  owner and manager read it in Settings -> Activity log; rows expire after 12
  months and go with the tenant on deletion. Plan and status:
  [`audit-log-plan.md`](./audit-log-plan.md). The DPA and `/privacy` text were
  updated to match.
- Low-stock email, live check (2026-12-15): the full path was run against the
  dev database - scanned 2 products, alerted 1 (zero stock against a threshold
  of 20), the email was queued and the queue drained (Brevo accepted it), and
  `lastLowStockAlertAt` updated. Then on **staging**, through a signed QStash
  request: 200, 3 products alerted and the email queue drained. The QStash
  schedules for all five cron endpoints now exist in **both** environments
  (see [`operations-runbook.md`](./operations-runbook.md) §5), so the
  `/cron-email` backstop runs in production too. No Render cron jobs are
  needed.
- Social proof from beta traders (real quotes only).
- Review the PostHog funnel after the first weeks using `marketing_cta_clicked`.

## P2 - later

Self-service refunds, richer dunning, EU/UK representative, arbitration clause,
automated WhatsApp delivery.

## What is already solid

- Core loops work end to end on staging: stock across locations, invoices,
  Paystack payments into the trader's own account, refunds, chargebacks,
  suspension, account export and deletion.
- Auth hardening, tenant isolation, 122 server unit tests, CI on every PR.
- The account-deletion and ObjectId bugs found on staging are fixed.
