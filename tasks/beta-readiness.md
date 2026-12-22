# Beta readiness

Assessment from 2026-12-15 (PRs #23-#33), for inviting the first real traders.
Scores and reasoning are in the conversation; this file is the working checklist.

**Verdict at that date:** closed beta with a punch list. Not ready for a public
"beta launch" until the company is registered and the Terms are in force.

## P0 - before the first 10 beta users

| # | Item | Owner | State |
| --- | --- | --- | --- |
| 1 | Create `privacy@ownashop.com` and prove it receives | owner | Not started - three documents already publish it |
| 2 | Run the data-request process | owner | Process written: [`data-request-process.md`](./data-request-process.md) |
| 3 | Register with the NDPC | owner | Prep notes: [`ndpc-registration.md`](./ndpc-registration.md) |
| 4 | Beta agreement users accept | owner + counsel | Draft: [`beta-agreement.md`](./beta-agreement.md) |
| 5 | Alert when the API is down or erroring | owner | **Partly done 2026-12-15** - Render health checks confirmed on both services; external monitor and Sentry projects still need accounts |
| 6 | One real Paystack dispute from the dashboard | owner | Logic is tested with signed webhooks; the provider path is not |

### Item 5 in detail

- Render runs health checks against `/health` on **both** services
  (`ownashop-staging` and `ownashop-api`, confirmed 2026-12-15) and emails on
  failed deploys.
- `/health/ready` was added: it returns 503 when MongoDB is unreachable, so an
  uptime monitor can detect a broken API instead of a process that answers.
- Still to set up (needs accounts): an external uptime monitor on
  `/health/ready` and the client, Sentry projects and DSNs on Render. The
  recommended alert recipients and exact settings are in
  [`operations-runbook.md`](./operations-runbook.md).

## P1 - during beta

- **Offline capture.** Payment capture while offline is now implemented
  (queue + idempotent replay) and a service worker caches the app shell, so a
  reload with no connection still opens the app. The offline invoice form and
  outbox list now load from device storage with no connection (local queries
  use TanStack Query `networkMode: "always"`). Still missing: cached server
  list data, so pages such as the invoice list or detail opened fresh offline
  cannot show server records. Query persistence is the next step and is a
  privacy decision (customer records would sit on the device), so it needs the
  owner's call. The marketing page's "works offline" claim is true for the
  loaded app, the offline invoice form/outbox, and the saved payment queue.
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
